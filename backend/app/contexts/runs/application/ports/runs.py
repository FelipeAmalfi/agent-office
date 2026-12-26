"""Pure application-owned ports; no adapter, storage or clock implementation."""

from contextlib import AbstractContextManager
from enum import StrEnum
from typing import Protocol

from app.contexts.runs.domain.run import Run, RunScope


class RunPermission(StrEnum):
    CREATE = "create"
    READ = "read"
    CLAIM = "claim"
    ADVANCE = "advance"
    CANCEL = "cancel"


class RunAuthorization(Protocol):
    """Trusted scoped decision, independent of Space-read permission."""

    def allows(self, scope: RunScope, permission: RunPermission) -> bool: ...


class RunClock(Protocol):
    """Trusted monotonic process-local integer time; no wall clock in domain."""

    def now(self) -> int: ...


class RunRepository(Protocol):
    """Scope all access by principal, Space and RunId.

    Idempotency namespace is operation/principal/Space/key, with exact immutable
    intent fingerprint including RunId. A mismatch conflicts without disclosing
    the old result. Receipt is the original immutable outcome, not latest state.
    Creation/receipt and cancellation/receipt/CAS must be atomic, including
    durable receipt binding to immutable intent and authoritative terminal state. Authorization
    and lease deadline must be rechecked atomically by future durable adapters;
    application checks alone cannot prove cross-process revocation/TOCTOU safety.
    """

    def read(self, scope: RunScope) -> Run | None: ...

    def replay(
        self, scope: RunScope, operation: RunPermission, key: str, intent: str
    ) -> Run | None: ...

    def create_once(self, scope: RunScope, key: str, intent: str, candidate: Run) -> Run: ...

    def cas(self, scope: RunScope, revision: int, candidate: Run) -> bool: ...

    def cancel_once(
        self, scope: RunScope, key: str, intent: str, revision: int, candidate: Run
    ) -> Run: ...


class RunTransaction(RunRepository, RunAuthorization, RunClock, Protocol):
    """A single scope-bound transaction owns authority, row locks, and time."""


class RunUnitOfWork(Protocol):
    """One complete command per transaction; no detached transaction ports."""

    def transaction(
        self, scope: RunScope, permission: RunPermission
    ) -> AbstractContextManager[RunTransaction]: ...
