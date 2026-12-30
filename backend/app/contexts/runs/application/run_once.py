"""One bounded synthetic execution over authoritative Run commands."""

from dataclasses import replace
from typing import Protocol

from app.contexts.runs.application.run_service import RunOperationFailed, RunUnavailable
from app.contexts.runs.domain.run import (
    MAX_LEASE,
    Evidence,
    EvidenceKind,
    Run,
    RunConflict,
    RunScope,
    RunStatus,
    Task,
    WorkerId,
    bounded,
    copy_run,
    copy_scope,
)


class RunCommands(Protocol):
    """Only the existing scoped reads and fenced mutations needed by the runner."""

    def read(self, scope: RunScope) -> Run: ...
    def claim(self, scope: RunScope, owner: WorkerId, revision: int, duration: int) -> Run: ...
    def advance(
        self, scope: RunScope, owner: WorkerId, fence: int, revision: int, evidence: Evidence
    ) -> Run: ...


def _scope(scope: RunScope) -> RunScope:
    try:
        return copy_scope(scope)
    except (AttributeError, ValueError, TypeError):
        pass
    raise RunUnavailable() from None


def _owner(owner: WorkerId) -> WorkerId:
    if type(owner) is not WorkerId:
        raise ValueError("Invalid worker")
    return WorkerId(owner.value)


def _snapshot(scope: RunScope, run: Run) -> Run:
    validated = copy_run(run)
    if validated.scope != scope:
        raise RunOperationFailed()
    return validated


def _claim_transition(before: Run, after: Run, owner: WorkerId) -> None:
    lease = after.lease
    if lease is None or lease.owner != owner:
        raise RunOperationFailed()
    expected = replace(
        before,
        status=RunStatus.RUNNING,
        revision=before.revision + 1,
        fence=before.fence + 1,
        lease=lease,
    )
    if after != expected or (
        before.lease is not None and lease.expires_at <= before.lease.expires_at
    ):
        raise RunOperationFailed()


def _advance_transition(before: Run, after: Run, evidence: Evidence) -> None:
    complete = evidence.task is Task.ANALYSIS
    expected = replace(
        before,
        revision=before.revision + 1,
        evidence=(*before.evidence, evidence),
        status=RunStatus.COMPLETED if complete else RunStatus.RUNNING,
        lease=None if complete else before.lease,
    )
    if after != expected:
        raise RunOperationFailed()


def run_once(commands: RunCommands, scope: RunScope, owner: WorkerId, duration: int) -> Run:
    """Read once, claim once, append at most two deterministic synthetic pieces of evidence.

    DB authorization, lease expiration, time and fencing remain authoritative.
    An observed failure (including unknown commit outcome) stops this invocation.
    A later explicitly initiated invocation reconciles by reading durable state.
    """
    scope = _scope(scope)
    try:
        owner = _owner(owner)
        bounded(duration, MAX_LEASE, 1)
        before = _snapshot(scope, commands.read(copy_scope(scope)))
        if before.status not in (RunStatus.QUEUED, RunStatus.RUNNING):
            return before
        current = _snapshot(
            scope,
            commands.claim(copy_scope(scope), _owner(owner), before.revision, duration),
        )
        _claim_transition(before, current, owner)
        steps = (
            Evidence(Task.RESEARCH, EvidenceKind.RESEARCH_FIXTURE),
            Evidence(Task.ANALYSIS, EvidenceKind.ANALYSIS_FIXTURE),
        )
        for evidence in steps[len(current.evidence) :]:
            following = _snapshot(
                scope,
                commands.advance(
                    copy_scope(scope),
                    _owner(owner),
                    current.fence,
                    current.revision,
                    Evidence(evidence.task, evidence.kind),
                ),
            )
            _advance_transition(current, following, evidence)
            current = following
        return current
    except RunUnavailable:
        failure = RunUnavailable
    except RunConflict:
        failure = RunConflict
    except Exception:
        failure = RunOperationFailed
    raise failure() from None
