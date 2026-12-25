"""Typed RED scaffold. No durable command implementation yet."""

from contextlib import AbstractContextManager
from dataclasses import dataclass, field

from app.application.ports.runs import RunPermission, RunTransaction
from app.application.run_service import RunOperationFailed
from app.domain.run import RunScope


@dataclass(frozen=True, slots=True)
class PostgresRunUnitOfWork:
    conninfo: str = field(repr=False)

    def transaction(
        self, scope: RunScope, permission: RunPermission
    ) -> AbstractContextManager[RunTransaction]:
        raise RunOperationFailed()
