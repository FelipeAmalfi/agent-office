"""Synthetic runner acceptance; no external calls or clock owned by runner."""

from dataclasses import replace
from uuid import uuid4

import pytest

from app.contexts.runs.application.run_once import run_once
from app.contexts.runs.application.run_service import RunOperationFailed, RunUnavailable
from app.contexts.runs.domain.run import (
    MAX_LEASE,
    Evidence,
    EvidenceKind,
    Lease,
    Run,
    RunConflict,
    RunId,
    RunScope,
    RunStatus,
    Task,
    WorkerId,
    Workflow,
)
from app.shared.kernel.identifiers import PrincipalId, SpaceId

SCOPE = RunScope(PrincipalId(uuid4()), SpaceId(uuid4()), RunId(uuid4()))
OTHER = RunScope(SCOPE.principal, SCOPE.space, RunId(uuid4()))
OWNER = WorkerId(uuid4())
OTHER_WORKER = WorkerId(uuid4())
RESEARCH = Evidence(Task.RESEARCH, EvidenceKind.RESEARCH_FIXTURE)
ANALYSIS = Evidence(Task.ANALYSIS, EvidenceKind.ANALYSIS_FIXTURE)
QUEUED = Run(SCOPE, Workflow.TWO_SPECIALISTS, 100)


class Commands:
    def __init__(self, run: Run = QUEUED, now: int = 10) -> None:
        self.run = run
        self.now = now
        self.calls: list[str] = []
        self.break_at = ""
        self.corrupt_at = ""
        self.corrupt = QUEUED

    def result(self, op: str) -> Run:
        if self.break_at == op:
            raise RuntimeError("synthetic raw error")
        return self.corrupt if self.corrupt_at == op else self.run

    def read(self, scope: RunScope) -> Run:
        self.calls.append("read")
        assert scope == SCOPE
        return self.result("read")

    def claim(self, scope: RunScope, owner: WorkerId, revision: int, duration: int) -> Run:
        self.calls.append("claim")
        assert scope == SCOPE
        self.run = self.run.claim(owner, revision, self.now, duration)
        return self.result("claim")

    def advance(
        self, scope: RunScope, owner: WorkerId, fence: int, revision: int, evidence: Evidence
    ) -> Run:
        self.calls.append(evidence.task.value)
        assert scope == SCOPE
        self.run = self.run.advance(owner, fence, revision, self.now, evidence)
        return self.result(evidence.task.value)


def test_queued_runs_two_missing_steps_once() -> None:
    cmd = Commands()
    result = run_once(cmd, SCOPE, OWNER, 20)
    assert result.status is RunStatus.COMPLETED
    assert result.evidence == (RESEARCH, ANALYSIS)
    assert result.revision == 3 and result.fence == 1 and result.lease is None
    assert cmd.calls == ["read", "claim", "research", "analysis"]
    assert result == cmd.run and result is not cmd.run


@pytest.mark.parametrize("duration", [False, True, 0, -1, MAX_LEASE + 1, 1.5])
def test_invalid_duration_no_port(duration: int) -> None:
    cmd = Commands()
    with pytest.raises(RunOperationFailed, match="^Run operation failed$"):
        run_once(cmd, SCOPE, OWNER, duration)
    assert cmd.calls == []


def test_invalid_scope_no_port() -> None:
    cmd = Commands()
    broken = RunScope(SCOPE.principal, SCOPE.space, SCOPE.run)
    object.__setattr__(broken, "run", SCOPE.space)
    with pytest.raises(RunUnavailable):
        run_once(cmd, broken, OWNER, 10)
    assert cmd.calls == []


def test_invalid_owner_no_port() -> None:
    cmd = Commands()
    broken = WorkerId(uuid4())
    object.__setattr__(broken, "value", "invalid")
    with pytest.raises(RunOperationFailed):
        run_once(cmd, SCOPE, broken, 10)
    assert cmd.calls == []


@pytest.mark.parametrize("terminal", [RunStatus.CANCELED, RunStatus.COMPLETED, RunStatus.FAILED])
def test_terminal_returns_copy_without_mutation(terminal: RunStatus) -> None:
    running = QUEUED.claim(OWNER, 0, 10, 20)
    if terminal is RunStatus.CANCELED:
        state = QUEUED.cancel(0, 10)
    elif terminal is RunStatus.FAILED:
        state = running.fail(OWNER, 1, 1, 10)
    else:
        state = running.advance(OWNER, 1, 1, 10, RESEARCH).advance(OWNER, 1, 2, 10, ANALYSIS)
    cmd = Commands(state)
    result = run_once(cmd, SCOPE, OWNER, 20)
    assert result == state and result is not state
    assert cmd.calls == ["read"]


def test_reclaim_preserves_research_and_only_advances_analysis() -> None:
    first = QUEUED.claim(OTHER_WORKER, 0, 10, 2).advance(OTHER_WORKER, 1, 1, 10, RESEARCH)
    cmd = Commands(first, now=12)
    result = run_once(cmd, SCOPE, OWNER, 20)
    assert result.status is RunStatus.COMPLETED
    assert result.revision == 4 and result.fence == 2
    assert result.evidence == (RESEARCH, ANALYSIS)
    assert cmd.calls == ["read", "claim", "analysis"]


def test_active_lease_is_authoritative_conflict_even_own_worker() -> None:
    cmd = Commands(QUEUED.claim(OWNER, 0, 10, 20))
    with pytest.raises(RunConflict):
        run_once(cmd, SCOPE, OWNER, 20)
    assert cmd.calls == ["read", "claim"]


@pytest.mark.parametrize(
    ("failure", "calls"),
    [
        ("read", ["read"]),
        ("claim", ["read", "claim"]),
        ("research", ["read", "claim", "research"]),
        ("analysis", ["read", "claim", "research", "analysis"]),
    ],
)
def test_lost_response_stops_without_retry(failure: str, calls: list[str]) -> None:
    cmd = Commands()
    cmd.break_at = failure
    with pytest.raises(RunOperationFailed, match="^Run operation failed$") as caught:
        run_once(cmd, SCOPE, OWNER, 20)
    assert caught.value.__cause__ is None
    assert cmd.calls == calls


@pytest.mark.parametrize(
    ("op", "bad"),
    [
        ("read", replace(QUEUED, scope=OTHER)),
        ("claim", QUEUED),
        ("claim", QUEUED.claim(OTHER_WORKER, 0, 10, 20)),
        ("claim", replace(QUEUED.claim(OWNER, 0, 10, 20), deadline=101)),
        ("research", QUEUED.claim(OWNER, 0, 10, 20)),
        (
            "research",
            replace(
                QUEUED.claim(OWNER, 0, 10, 20).advance(OWNER, 1, 1, 10, RESEARCH),
                lease=Lease(OWNER, 1, 31),
            ),
        ),
        ("analysis", QUEUED.claim(OWNER, 0, 10, 20).advance(OWNER, 1, 1, 10, RESEARCH)),
    ],
)
def test_unexpected_returned_transition_stops(op: str, bad: Run) -> None:
    cmd = Commands()
    cmd.corrupt_at, cmd.corrupt = op, bad
    with pytest.raises(RunOperationFailed):
        run_once(cmd, SCOPE, OWNER, 20)
    assert cmd.calls[-1] == op


@pytest.mark.parametrize("field", ["scope", "status", "revision", "workflow", "evidence", "lease"])
def test_mutated_snapshot_fails_closed(field: str) -> None:
    cmd = Commands()
    corrupted = replace(QUEUED)
    object.__setattr__(corrupted, field, object())
    cmd.corrupt_at, cmd.corrupt = "read", corrupted
    with pytest.raises(RunOperationFailed):
        run_once(cmd, SCOPE, OWNER, 20)
    assert cmd.calls == ["read"]
