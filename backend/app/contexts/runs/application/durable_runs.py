"""Application-owned transactional command boundary, independent of storage."""

from collections.abc import Callable
from dataclasses import dataclass, field

from app.contexts.runs.application.ports.runs import RunPermission, RunUnitOfWork
from app.contexts.runs.application.run_service import RunService, _checked_scope
from app.contexts.runs.domain.run import Evidence, Run, RunScope, WorkerId, Workflow


@dataclass(frozen=True, slots=True)
class DurableRunService:
    unit_of_work: RunUnitOfWork = field(repr=False)

    def _execute(
        self, scope: RunScope, permission: RunPermission, command: Callable[[RunService], Run]
    ) -> Run:
        scope = _checked_scope(scope)
        with self.unit_of_work.transaction(scope, permission) as tx:
            return command(RunService(tx, tx, tx))

    def create(self, scope: RunScope, key: str, workflow: Workflow, deadline: int) -> Run:
        return self._execute(
            scope,
            RunPermission.CREATE,
            lambda service: service.create(scope, key, workflow, deadline),
        )

    def read(self, scope: RunScope) -> Run:
        return self._execute(scope, RunPermission.READ, lambda service: service.read(scope))

    def claim(self, scope: RunScope, owner: WorkerId, revision: int, duration: int) -> Run:
        return self._execute(
            scope,
            RunPermission.CLAIM,
            lambda service: service.claim(scope, owner, revision, duration),
        )

    def advance(
        self, scope: RunScope, owner: WorkerId, fence: int, revision: int, evidence: Evidence
    ) -> Run:
        return self._execute(
            scope,
            RunPermission.ADVANCE,
            lambda service: service.advance(scope, owner, fence, revision, evidence),
        )

    def fail(self, scope: RunScope, owner: WorkerId, fence: int, revision: int) -> Run:
        return self._execute(
            scope,
            RunPermission.ADVANCE,
            lambda service: service.fail(scope, owner, fence, revision),
        )

    def cancel(self, scope: RunScope, key: str, revision: int) -> Run:
        return self._execute(
            scope, RunPermission.CANCEL, lambda service: service.cancel(scope, key, revision)
        )
