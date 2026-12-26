"""QA-first scoped application acceptance with a deliberately in-memory fake."""

from collections.abc import Callable
from dataclasses import dataclass, field, replace
from typing import cast

import pytest

from app.contexts.runs.application.ports.runs import RunPermission
from app.contexts.runs.application.run_service import RunOperationFailed, RunService, RunUnavailable
from app.contexts.runs.domain.run import (
    Evidence,
    EvidenceKind,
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

P = PrincipalId.parse("11111111-1111-4111-8111-111111111111")
P2 = PrincipalId.parse("66666666-6666-4666-8666-666666666666")
S = SpaceId.parse("22222222-2222-4222-8222-222222222222")
S2 = SpaceId.parse("77777777-7777-4777-8777-777777777777")
R = RunId.parse("33333333-3333-4333-8333-333333333333")
R2 = RunId.parse("88888888-8888-4888-8888-888888888888")
A = WorkerId.parse("44444444-4444-4444-8444-444444444444")
B = WorkerId.parse("55555555-5555-4555-8555-555555555555")
SCOPE = RunScope(P, S, R)
W = Workflow.TWO_SPECIALISTS
RESEARCH = Evidence(Task.RESEARCH, EvidenceKind.RESEARCH_FIXTURE)
ANALYSIS = Evidence(Task.ANALYSIS, EvidenceKind.ANALYSIS_FIXTURE)


@dataclass
class Clock:
    value: int = 10

    def now(self) -> int:
        return self.value


@dataclass
class Grants:
    allowed: set[tuple[RunScope, RunPermission]] = field(default_factory=set)
    calls: list[tuple[RunScope, RunPermission]] = field(default_factory=list)
    deny_after: int | None = None
    malformed: bool = False
    on_check: Callable[[], None] | None = None

    def allows(self, scope: RunScope, permission: RunPermission) -> bool:
        self.calls.append((scope, permission))
        if self.on_check is not None:
            self.on_check()
        if self.malformed:
            return cast(bool, 1)
        return (scope, permission) in self.allowed and (
            self.deny_after is None or len(self.calls) <= self.deny_after
        )


@dataclass
class MemoryRepository:
    """Test double only: operations are atomic within this synchronous fixture, not durable."""

    rows: dict[RunScope, Run] = field(default_factory=dict)
    receipts: dict[tuple[RunPermission, PrincipalId, SpaceId, str], tuple[str, Run]] = field(
        default_factory=dict
    )
    calls: list[tuple[str, RunScope]] = field(default_factory=list)
    conflict: bool = False
    corrupt: Run | None = None
    fail_read: bool = False
    corrupt_cancel: bool = False

    def read(self, scope: RunScope) -> Run | None:
        self.calls.append(("read", scope))
        if self.fail_read:
            raise RuntimeError("synthetic prohibited adapter detail")
        return self.corrupt if self.corrupt is not None else self.rows.get(scope)

    def replay(
        self, scope: RunScope, operation: RunPermission, key: str, intent: str
    ) -> Run | None:
        self.calls.append(("replay", scope))
        record = self.receipts.get((operation, scope.principal, scope.space, key))
        if record is None:
            return None
        if record[0] != intent:
            raise RunConflict()
        return record[1]

    def create_once(self, scope: RunScope, key: str, intent: str, candidate: Run) -> Run:
        self.calls.append(("create", scope))
        prior = self.replay(scope, RunPermission.CREATE, key, intent)
        if prior is not None:
            return prior
        if scope in self.rows:
            raise RunConflict()
        self.rows[scope] = candidate
        self.receipts[(RunPermission.CREATE, scope.principal, scope.space, key)] = (
            intent,
            candidate,
        )
        return candidate

    def cas(self, scope: RunScope, revision: int, candidate: Run) -> bool:
        self.calls.append(("cas", scope))
        current = self.rows.get(scope)
        if self.conflict or current is None or current.revision != revision:
            return False
        self.rows[scope] = candidate
        return True

    def cancel_once(
        self, scope: RunScope, key: str, intent: str, revision: int, candidate: Run
    ) -> Run:
        self.calls.append(("cancel", scope))
        prior = self.replay(scope, RunPermission.CANCEL, key, intent)
        if prior is not None:
            return prior
        if not self.cas(scope, revision, candidate):
            raise RunConflict()
        self.receipts[(RunPermission.CANCEL, scope.principal, scope.space, key)] = (
            intent,
            candidate,
        )
        return (
            replace(candidate, deadline=candidate.deadline + 1)
            if self.corrupt_cancel
            else candidate
        )


@pytest.fixture
def setup() -> tuple[RunService, MemoryRepository, Grants, Clock]:
    repo = MemoryRepository()
    grants = Grants({(SCOPE, p) for p in RunPermission})
    clock = Clock()
    return RunService(repo, grants, clock), repo, grants, clock


def test_create_replay_conflict_and_independent_namespace(
    setup: tuple[RunService, MemoryRepository, Grants, Clock],
) -> None:
    service, repo, grants, _ = setup
    q = service.create(SCOPE, "same-key", W, 100)
    assert service.create(SCOPE, "same-key", W, 100) == q
    with pytest.raises(RunConflict):
        service.create(SCOPE, "same-key", W, 101)
    other_run = RunScope(P, S, R2)
    grants.allowed.update((other_run, p) for p in RunPermission)
    with pytest.raises(RunConflict):
        service.create(other_run, "same-key", W, 100)
    for other in (RunScope(P2, S, R), RunScope(P, S2, R)):
        grants.allowed.update((other, p) for p in RunPermission)
        assert service.create(other, "same-key", W, 100).scope == other
    assert len(repo.rows) == 3


def test_authorization_before_io_and_per_permission(
    setup: tuple[RunService, MemoryRepository, Grants, Clock],
) -> None:
    service, repo, grants, _ = setup
    for scope in (RunScope(P2, S, R), RunScope(P, S2, R)):
        with pytest.raises(RunUnavailable):
            service.read(scope)
        with pytest.raises(RunUnavailable):
            service.create(scope, "key", W, 100)
    assert not repo.calls
    grants.allowed = {(SCOPE, RunPermission.READ)}
    with pytest.raises(RunUnavailable):
        service.create(SCOPE, "key", W, 100)
    assert not repo.calls
    grants.malformed = True
    with pytest.raises(RunUnavailable):
        service.read(SCOPE)
    assert not repo.calls


def test_revocation_before_cas_fails_closed(
    setup: tuple[RunService, MemoryRepository, Grants, Clock],
) -> None:
    service, repo, grants, _ = setup
    q = service.create(SCOPE, "key", W, 100)
    grants.calls.clear()
    # Allow initial operation/read authorization, then deny the second authorization before CAS.
    grants.deny_after = 2
    with pytest.raises(RunUnavailable):
        service.claim(SCOPE, A, 0, 10)
    assert repo.rows[SCOPE] == q
    assert not any(op == "cas" for op, _ in repo.calls)


def test_revoke_before_create_atomic_mutation(
    setup: tuple[RunService, MemoryRepository, Grants, Clock],
) -> None:
    service, repo, grants, _ = setup
    grants.deny_after = 2
    with pytest.raises(RunUnavailable):
        service.create(SCOPE, "key", W, 100)
    assert repo.rows == {}


def test_read_then_claim_advance_cancel_replay_and_late_worker(
    setup: tuple[RunService, MemoryRepository, Grants, Clock],
) -> None:
    service, repo, _, clock = setup
    q = service.create(SCOPE, "key", W, 100)
    assert service.read(SCOPE) == q
    c = service.claim(SCOPE, A, 0, 10)
    clock.value = 11
    one = service.advance(SCOPE, A, c.fence, c.revision, RESEARCH)
    canceled = service.cancel(SCOPE, "key", one.revision)
    assert canceled.status is RunStatus.CANCELED
    assert service.cancel(SCOPE, "key", one.revision) == canceled
    with pytest.raises(RunConflict):
        service.cancel(SCOPE, "key", one.revision + 1)
    with pytest.raises(RunConflict):
        service.advance(SCOPE, A, one.fence, one.revision, ANALYSIS)
    assert repo.rows[SCOPE].evidence == (RESEARCH,)


def test_cas_conflict_does_not_retry(
    setup: tuple[RunService, MemoryRepository, Grants, Clock],
) -> None:
    service, repo, _, _ = setup
    q = service.create(SCOPE, "key", W, 100)
    repo.conflict = True
    with pytest.raises(RunConflict):
        service.claim(SCOPE, A, 0, 10)
    assert repo.rows[SCOPE] == q
    assert sum(op == "cas" for op, _ in repo.calls) == 1


def test_corrupt_adapter_scope_and_error_are_sanitized(
    setup: tuple[RunService, MemoryRepository, Grants, Clock], caplog: pytest.LogCaptureFixture
) -> None:
    service, repo, _, _ = setup
    q = service.create(SCOPE, "key", W, 100)
    repo.corrupt = replace(q, scope=RunScope(P2, S, R))
    with pytest.raises(RunOperationFailed, match="^Run operation failed$"):
        service.read(SCOPE)
    repo.corrupt = None
    repo.fail_read = True
    with pytest.raises(RunOperationFailed, match="^Run operation failed$") as err:
        service.read(SCOPE)
    assert err.value.__context__ is None
    assert "synthetic prohibited adapter detail" not in caplog.text


def test_invalid_idempotency_key_and_read_revoke_never_mutates(
    setup: tuple[RunService, MemoryRepository, Grants, Clock],
) -> None:
    service, repo, grants, _ = setup
    for key in ("", "x" * 65, "contains spaces"):
        with pytest.raises((ValueError, RunUnavailable)):
            service.create(SCOPE, key, W, 100)
    assert not repo.rows
    service.create(SCOPE, "ok", W, 100)
    grants.allowed.remove((SCOPE, RunPermission.READ))
    with pytest.raises(RunUnavailable):
        service.read(SCOPE)


def test_fail_permission_and_reclaim_after_expiry(
    setup: tuple[RunService, MemoryRepository, Grants, Clock],
) -> None:
    service, _, grants, clock = setup
    service.create(SCOPE, "key", W, 100)
    c = service.claim(SCOPE, A, 0, 5)
    one = service.advance(SCOPE, A, c.fence, c.revision, RESEARCH)
    clock.value = 15
    new = service.claim(SCOPE, B, one.revision, 10)
    assert new.evidence == (RESEARCH,)
    with pytest.raises(RunConflict):
        service.fail(SCOPE, A, one.fence, new.revision)
    grants.allowed.remove((SCOPE, RunPermission.ADVANCE))
    with pytest.raises(RunUnavailable):
        service.fail(SCOPE, B, new.fence, new.revision)


def test_lease_expires_during_precommit_authorization(
    setup: tuple[RunService, MemoryRepository, Grants, Clock],
) -> None:
    service, repo, grants, clock = setup
    service.create(SCOPE, "key", W, 100)
    c = service.claim(SCOPE, A, 0, 5)
    grants.calls.clear()
    grants.on_check = lambda: setattr(clock, "value", 15) if len(grants.calls) == 6 else None
    with pytest.raises(RunConflict):
        service.advance(SCOPE, A, c.fence, c.revision, RESEARCH)
    assert repo.rows[SCOPE] == c


def test_cancel_malformed_receipt_never_returns_unauthenticated_snapshot(
    setup: tuple[RunService, MemoryRepository, Grants, Clock],
) -> None:
    service, repo, _, _ = setup
    service.create(SCOPE, "key", W, 100)
    repo.corrupt_cancel = True
    with pytest.raises(RunOperationFailed):
        service.cancel(SCOPE, "cancel-key", 0)
    assert repo.rows[SCOPE].status is RunStatus.CANCELED
    assert sum(op == "cancel" for op, _ in repo.calls) == 1


def test_create_replay_after_deadline_does_not_create_new_run(
    setup: tuple[RunService, MemoryRepository, Grants, Clock],
) -> None:
    service, repo, _, clock = setup
    q = service.create(SCOPE, "key", W, 100)
    clock.value = 100
    assert service.create(SCOPE, "key", W, 100) == q
    assert sum(op == "create" for op, _ in repo.calls) == 1


def test_unreachable_adapter_revision_gap_is_generic_failure(
    setup: tuple[RunService, MemoryRepository, Grants, Clock],
) -> None:
    service, repo, _, _ = setup
    service.create(SCOPE, "key", W, 100)
    current = service.claim(SCOPE, A, 0, 10)
    malformed = replace(current)
    object.__setattr__(malformed, "revision", current.revision + 1)
    repo.corrupt = malformed
    with pytest.raises(RunOperationFailed, match="^Run operation failed$"):
        service.read(SCOPE)
    assert repo.rows[SCOPE] == current


def test_unreachable_adapter_revision_cannot_advance_cas(
    setup: tuple[RunService, MemoryRepository, Grants, Clock],
) -> None:
    service, repo, _, _ = setup
    service.create(SCOPE, "key", W, 100)
    current = service.claim(SCOPE, A, 0, 10)
    malformed = replace(current)
    object.__setattr__(malformed, "revision", 50)
    repo.corrupt = malformed
    repo.rows[SCOPE] = malformed
    repo.calls.clear()
    with pytest.raises(RunOperationFailed, match="^Run operation failed$"):
        service.advance(SCOPE, A, 1, 50, RESEARCH)
    assert not any(op == "cas" for op, _ in repo.calls)


@pytest.mark.parametrize("fault", ["receipt", "missing-row", "altered-row"])
def test_cancel_replay_requires_exact_terminal_authoritative_row(
    setup: tuple[RunService, MemoryRepository, Grants, Clock], fault: str
) -> None:
    service, repo, _, _ = setup
    service.create(SCOPE, "key", W, 100)
    terminal = service.cancel(SCOPE, "cancel-key", 0)
    key = (RunPermission.CANCEL, SCOPE.principal, SCOPE.space, "cancel-key")
    intent, _ = repo.receipts[key]
    if fault == "receipt":
        repo.receipts[key] = (intent, replace(terminal, deadline=999))
    elif fault == "missing-row":
        del repo.rows[SCOPE]
    else:
        repo.rows[SCOPE] = replace(terminal, deadline=999)
    repo.calls.clear()
    with pytest.raises(RunOperationFailed, match="^Run operation failed$"):
        service.cancel(SCOPE, "cancel-key", 0)
    assert not any(op in ("cas", "cancel") for op, _ in repo.calls)


def test_valid_cancel_replay_rechecks_read_authority_without_mutation(
    setup: tuple[RunService, MemoryRepository, Grants, Clock],
) -> None:
    service, repo, grants, _ = setup
    service.create(SCOPE, "key", W, 100)
    terminal = service.cancel(SCOPE, "cancel-key", 0)
    repo.calls.clear()
    assert service.cancel(SCOPE, "cancel-key", 0) == terminal
    assert any(op == "read" for op, _ in repo.calls)
    assert not any(op in ("cas", "cancel") for op, _ in repo.calls)
    grants.calls.clear()
    grants.deny_after = 6
    with pytest.raises(RunUnavailable):
        service.cancel(SCOPE, "cancel-key", 0)
