"""QA-first acceptance: immutable synthetic workflow, fencing and boundaries."""

from dataclasses import FrozenInstanceError, replace
from typing import cast
from uuid import UUID

import pytest

from app.contexts.runs.domain.run import (
    MAX_LEASE,
    MAX_REVISION,
    MAX_TIME,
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
    copy_run,
)
from app.shared.kernel.identifiers import PrincipalId, SpaceId

P = PrincipalId.parse("11111111-1111-4111-8111-111111111111")
S = SpaceId.parse("22222222-2222-4222-8222-222222222222")
R = RunId.parse("33333333-3333-4333-8333-333333333333")
A = WorkerId.parse("44444444-4444-4444-8444-444444444444")
B = WorkerId.parse("55555555-5555-4555-8555-555555555555")
SCOPE = RunScope(P, S, R)
W = Workflow.TWO_SPECIALISTS
RESEARCH = Evidence(Task.RESEARCH, EvidenceKind.RESEARCH_FIXTURE)
ANALYSIS = Evidence(Task.ANALYSIS, EvidenceKind.ANALYSIS_FIXTURE)


def queued() -> Run:
    return Run.create(SCOPE, W, 100, 10)


def claimed() -> Run:
    return queued().claim(A, 0, 11, 20)


def test_sequential_immutable_success() -> None:
    q = queued()
    c = q.claim(A, 0, 11, 20)
    r = c.advance(A, 1, 1, 12, RESEARCH)
    done = r.advance(A, 1, 2, 13, ANALYSIS)
    assert (q.status, c.status, r.status, done.status) == (
        RunStatus.QUEUED,
        RunStatus.RUNNING,
        RunStatus.RUNNING,
        RunStatus.COMPLETED,
    )
    assert (q.revision, c.revision, r.revision, done.revision) == (0, 1, 2, 3)
    assert (q.evidence, c.evidence, r.evidence, done.evidence) == (
        (),
        (),
        (RESEARCH,),
        (RESEARCH, ANALYSIS),
    )
    assert done.lease is None
    with pytest.raises(FrozenInstanceError):
        setattr(q, "revision" + "", 9)


@pytest.mark.parametrize(
    "deadline,now", [(10, 10), (9, 10), (True, 0), (100, True), (-1, 0), (MAX_TIME + 1, 0)]
)
def test_deadline_exact_and_integer_bounds(deadline: int, now: int) -> None:
    with pytest.raises((ValueError, RunConflict)):
        Run.create(SCOPE, W, deadline, now)


def test_canonical_ids_and_workflow_only() -> None:
    with pytest.raises(ValueError):
        RunId(UUID(int=0))
    with pytest.raises(ValueError):
        Run.create(SCOPE, cast(Workflow, "synthetic-two-specialists@1"), 100, 1)
    with pytest.raises(ValueError):
        RunScope(P, S, cast(RunId, A))


@pytest.mark.parametrize("duration", [0, -1, True, MAX_LEASE + 1])
def test_invalid_lease_duration(duration: int) -> None:
    with pytest.raises((ValueError, RunConflict)):
        queued().claim(A, 0, 10, duration)


def test_expiry_and_reclaim_preserve_checkpoint() -> None:
    c = claimed().advance(A, 1, 1, 12, RESEARCH)
    with pytest.raises(RunConflict):
        c.claim(B, 2, 30, 10)
    with pytest.raises(RunConflict):
        c.advance(A, 1, 2, 31, ANALYSIS)
    new = c.claim(B, 2, 31, 10)
    assert new.evidence == (RESEARCH,)
    assert new.fence == 2
    assert new.revision == 3
    with pytest.raises(RunConflict):
        new.advance(A, 1, 3, 32, ANALYSIS)
    assert new.advance(B, 2, 3, 32, ANALYSIS).status is RunStatus.COMPLETED


def test_deadline_caps_lease_and_worker_cannot_advance_at_deadline() -> None:
    q = Run.create(SCOPE, W, 20, 10)
    c = q.claim(A, 0, 19, 10)
    assert c.lease == Lease(A, 1, 20)
    with pytest.raises(RunConflict):
        c.advance(A, 1, 1, 20, RESEARCH)
    with pytest.raises(RunConflict):
        q.claim(A, 0, 20, 1)


@pytest.mark.parametrize("worker,fence,revision", [(B, 1, 1), (A, 2, 1), (A, 1, 0), (A, True, 1)])
def test_stale_worker_fence_and_revision(worker: WorkerId, fence: int, revision: int) -> None:
    with pytest.raises((ValueError, RunConflict)):
        claimed().advance(worker, fence, revision, 12, RESEARCH)


def test_wrong_out_of_order_repeated_evidence() -> None:
    c = claimed()
    with pytest.raises((ValueError, RunConflict)):
        c.advance(A, 1, 1, 12, ANALYSIS)
    with pytest.raises(ValueError):
        Evidence(Task.RESEARCH, EvidenceKind.ANALYSIS_FIXTURE)
    one = c.advance(A, 1, 1, 12, RESEARCH)
    with pytest.raises(RunConflict):
        one.advance(A, 1, 2, 13, RESEARCH)


def test_terminal_transitions_and_late_worker() -> None:
    c = claimed()
    for terminal in [
        c.cancel(1, 12),
        c.fail(A, 1, 1, 12),
        c.advance(A, 1, 1, 12, RESEARCH).advance(A, 1, 2, 13, ANALYSIS),
    ]:
        assert terminal.lease is None
        with pytest.raises(RunConflict):
            terminal.claim(B, terminal.revision, 13, 10)
        with pytest.raises(RunConflict):
            terminal.cancel(terminal.revision, 13)
        with pytest.raises(RunConflict):
            terminal.advance(A, 1, terminal.revision, 13, RESEARCH)
        with pytest.raises(RunConflict):
            terminal.fail(A, 1, terminal.revision, 13)


def test_snapshot_corruption_and_repr() -> None:
    q = queued()
    assert P.as_text() not in repr(q)
    assert R.as_text() not in repr(q)
    corrupted = copy_run(q)
    object.__setattr__(corrupted, "revision", True)
    with pytest.raises(ValueError):
        copy_run(corrupted)
    with pytest.raises(ValueError):
        replace(q, evidence=(ANALYSIS,))
    with pytest.raises((ValueError, RunConflict)):
        replace(claimed(), revision=MAX_REVISION).advance(A, 1, MAX_REVISION, 12, RESEARCH)


@pytest.mark.parametrize(
    "status", [RunStatus.RUNNING, RunStatus.COMPLETED, RunStatus.FAILED, RunStatus.CANCELED]
)
def test_unreachable_revision_gaps_are_rejected(status: RunStatus) -> None:
    c = claimed()
    if status is RunStatus.COMPLETED:
        current = c.advance(A, 1, 1, 12, RESEARCH).advance(A, 1, 2, 13, ANALYSIS)
    elif status is RunStatus.FAILED:
        current = c.fail(A, 1, 1, 12)
    elif status is RunStatus.CANCELED:
        current = c.cancel(1, 12)
    else:
        current = c
    with pytest.raises(ValueError):
        replace(current, revision=current.revision + 1)


def test_legal_revision_fence_boundaries_and_queued_cancel() -> None:
    q = queued()
    cancel = q.cancel(0, 10)
    assert (cancel.fence, cancel.revision, cancel.evidence) == (0, 1, ())
    c = claimed()
    top = replace(c, fence=MAX_REVISION, revision=MAX_REVISION, lease=Lease(A, MAX_REVISION, 31))
    assert copy_run(top) == top
    with pytest.raises(RunConflict):
        top.advance(A, MAX_REVISION, MAX_REVISION, 12, RESEARCH)
    checkpoint = replace(
        c,
        fence=MAX_REVISION - 1,
        revision=MAX_REVISION,
        lease=Lease(A, MAX_REVISION - 1, 31),
        evidence=(RESEARCH,),
    )
    assert copy_run(checkpoint) == checkpoint
