"""Scoped synthetic Run operations; no HTTP, durable adapter or tool call."""

import re
from collections.abc import Callable
from dataclasses import dataclass, field
from hashlib import sha256

from app.contexts.runs.application.ports.runs import (
    RunAuthorization,
    RunClock,
    RunPermission,
    RunRepository,
)
from app.contexts.runs.domain.run import (
    MAX_REVISION,
    MAX_TIME,
    Evidence,
    Run,
    RunConflict,
    RunScope,
    RunStatus,
    WorkerId,
    Workflow,
    bounded,
    copy_run,
    copy_scope,
)


class RunUnavailable(Exception):
    def __init__(self) -> None:
        super().__init__("Run unavailable")


class RunOperationFailed(Exception):
    def __init__(self) -> None:
        super().__init__("Run operation failed")


def _checked_scope(scope: RunScope) -> RunScope:
    try:
        return copy_scope(scope)
    except (AttributeError, TypeError, ValueError):
        pass
    raise RunUnavailable() from None


def _key(value: str) -> str:
    if type(value) is not str or re.fullmatch(r"[A-Za-z0-9_-]{1,64}", value) is None:
        raise ValueError("Invalid run request")
    return value


def _intent(scope: RunScope, operation: RunPermission, number: int) -> str:
    # Canonical and bounded; no prompt, credential, arbitrary text or raw key.
    # RunId is part of the intent; principal and Space also delimit the namespace.
    raw = f"v1:{operation.value}:{scope.run.as_text()}:{number}"
    return sha256(raw.encode("ascii")).hexdigest()


def _repository[T](call: Callable[[], T]) -> T:
    try:
        return call()
    except RunConflict:
        conflict = True
    except Exception:
        conflict = False
    if conflict:
        raise RunConflict() from None
    raise RunOperationFailed() from None


def _snapshot(scope: RunScope, result: Run | None) -> Run:
    if result is None:
        raise RunUnavailable()
    try:
        copy = copy_run(result)
        if copy.scope == scope:
            return copy
    except (AttributeError, ValueError, TypeError):
        pass
    raise RunOperationFailed() from None


@dataclass(frozen=True, slots=True)
class RunService:
    repository: RunRepository = field(repr=False)
    authorization: RunAuthorization = field(repr=False)
    clock: RunClock = field(repr=False)

    def _authorize(self, scope: RunScope, permission: RunPermission) -> None:
        # Mutations returning a snapshot also require read; action grants are not interchangeable.
        permissions = (
            (RunPermission.READ,)
            if permission is RunPermission.READ
            else (permission, RunPermission.READ)
        )
        try:
            allowed = all(
                self.authorization.allows(copy_scope(scope), item) is True for item in permissions
            )
        except Exception:
            allowed = False
        if not allowed:
            raise RunUnavailable() from None

    def _now(self) -> int:
        try:
            return bounded(self.clock.now(), MAX_TIME)
        except Exception:
            pass
        raise RunOperationFailed() from None

    def _read(self, scope: RunScope, permission: RunPermission) -> Run:
        self._authorize(scope, permission)
        entry = _repository(lambda: self.repository.read(copy_scope(scope)))
        snapshot = _snapshot(scope, entry)
        # Revoked during the lookup must not disclose a returned snapshot.
        self._authorize(scope, permission)
        return snapshot

    def _replay(
        self, scope: RunScope, operation: RunPermission, key: str, intent: str
    ) -> Run | None:
        self._authorize(scope, operation)
        entry = _repository(
            lambda: self.repository.replay(copy_scope(scope), operation, key, intent)
        )
        self._authorize(scope, operation)
        return None if entry is None else _snapshot(scope, entry)

    def _created(self, scope: RunScope, result: Run, deadline: int) -> Run:
        if result.status is not RunStatus.QUEUED or result.deadline != deadline:
            raise RunOperationFailed()
        self._authorize(scope, RunPermission.CREATE)
        return result

    def create(self, scope: RunScope, key: str, workflow: Workflow, deadline: int) -> Run:
        scope = _checked_scope(scope)
        key = _key(key)
        if workflow is not Workflow.TWO_SPECIALISTS:
            raise ValueError("Invalid run request")
        bounded(deadline, MAX_TIME, 1)
        intent = _intent(scope, RunPermission.CREATE, deadline)
        replay = self._replay(scope, RunPermission.CREATE, key, intent)
        if replay is not None:
            return self._created(scope, replay, deadline)
        self._authorize(scope, RunPermission.CREATE)
        candidate = Run.create(scope, workflow, deadline, self._now())
        result = _repository(
            lambda: self.repository.create_once(copy_scope(scope), key, intent, copy_run(candidate))
        )
        return self._created(scope, _snapshot(scope, result), deadline)

    def read(self, scope: RunScope) -> Run:
        return self._read(_checked_scope(scope), RunPermission.READ)

    def _mutate(
        self,
        scope: RunScope,
        permission: RunPermission,
        expected: int,
        transition: Callable[[Run, int], Run],
    ) -> Run:
        scope = _checked_scope(scope)
        bounded(expected, MAX_REVISION)
        current = self._read(scope, permission)
        if current.revision != expected:
            raise RunConflict()
        self._authorize(scope, permission)
        # Sample time after the final authorization check; future storage must make
        # authorization, deadline/fence checks and CAS atomic.
        candidate = transition(current, self._now())
        result = _repository(
            lambda: self.repository.cas(copy_scope(scope), expected, copy_run(candidate))
        )
        if result is False:
            raise RunConflict()
        if result is not True:
            raise RunOperationFailed()
        self._authorize(scope, permission)
        return candidate

    def claim(self, scope: RunScope, owner: WorkerId, revision: int, duration: int) -> Run:
        return self._mutate(
            scope,
            RunPermission.CLAIM,
            revision,
            lambda run, now: run.claim(owner, revision, now, duration),
        )

    def advance(
        self, scope: RunScope, owner: WorkerId, fence: int, revision: int, evidence: Evidence
    ) -> Run:
        return self._mutate(
            scope,
            RunPermission.ADVANCE,
            revision,
            lambda run, now: run.advance(owner, fence, revision, now, evidence),
        )

    def fail(self, scope: RunScope, owner: WorkerId, fence: int, revision: int) -> Run:
        return self._mutate(
            scope,
            RunPermission.ADVANCE,
            revision,
            lambda run, now: run.fail(owner, fence, revision, now),
        )

    @staticmethod
    def _canceled(result: Run, revision: int) -> Run:
        if result.status is not RunStatus.CANCELED or result.revision != revision + 1:
            raise RunOperationFailed()
        return result

    def cancel(self, scope: RunScope, key: str, revision: int) -> Run:
        scope = _checked_scope(scope)
        key = _key(key)
        bounded(revision, MAX_REVISION)
        intent = _intent(scope, RunPermission.CANCEL, revision)
        replay = self._replay(scope, RunPermission.CANCEL, key, intent)
        if replay is not None:
            receipt = self._canceled(replay, revision)
            # Terminal runs are immutable. Even a shape-valid receipt must
            # match the scope-bound authoritative terminal row exactly.
            self._authorize(scope, RunPermission.CANCEL)
            row = _repository(lambda: self.repository.read(copy_scope(scope)))
            self._authorize(scope, RunPermission.CANCEL)
            if row is None or _snapshot(scope, row) != receipt:
                raise RunOperationFailed()
            return receipt
        current = self._read(scope, RunPermission.CANCEL)
        self._authorize(scope, RunPermission.CANCEL)
        candidate = current.cancel(revision, self._now())
        result = _repository(
            lambda: self.repository.cancel_once(
                copy_scope(scope), key, intent, revision, copy_run(candidate)
            )
        )
        self._authorize(scope, RunPermission.CANCEL)
        receipt = self._canceled(_snapshot(scope, result), revision)
        if receipt != candidate:
            raise RunOperationFailed()
        return receipt
