"""Projection-only PostgreSQL adapter; one authorization + snapshot statement."""

from dataclasses import dataclass, field

from app.contexts.runs.application.ports.run_snapshots import RunReadSnapshot
from app.contexts.runs.domain.run import RunId, RunScope, RunStatus, Workflow, copy_scope
from app.shared.infrastructure.postgres.read_transaction import (
    PersistenceUnavailable,
    fetch_read_only,
)
from app.shared.kernel.identifiers import PrincipalId, SpaceId

_RUN = """
SELECT r.principal_id, r.space_id, r.run_id, r.status, r.workflow, r.revision
FROM agent_office.space_membership AS m
JOIN agent_office.run_grant AS g ON g.principal_id = m.principal_id AND g.space_id = m.space_id
JOIN agent_office.run AS r ON r.principal_id = g.principal_id AND r.space_id = g.space_id
WHERE m.principal_id = %s AND m.space_id = %s AND r.run_id = %s
  AND m.status = 'active' AND g.allow_read IS TRUE
"""


@dataclass(frozen=True, slots=True)
class PostgresRunReadRepository:
    """Trusted SELECT-only login. No locks, mutation, receipts, or writer fallback."""

    conninfo: str = field(repr=False)

    def read(self, scope: RunScope) -> RunReadSnapshot | None:
        try:
            expected = copy_scope(scope)
            row = fetch_read_only(
                self.conninfo,
                _RUN,
                (expected.principal.value, expected.space.value, expected.run.value),
            )
            if row is None:
                return None
            if type(row) is not tuple or len(row) != 6:
                raise ValueError("Invalid projection")
            principal, space, run, status, workflow, revision = row
            actual = RunScope(PrincipalId(principal), SpaceId(space), RunId(run))
            if actual != expected:
                return None
            if type(status) is not str or type(workflow) is not str or type(revision) is not int:
                raise ValueError("Invalid projection")
            return RunReadSnapshot(actual, RunStatus(status), Workflow(workflow), revision)
        except (TypeError, ValueError, AttributeError):
            pass
        raise PersistenceUnavailable() from None
