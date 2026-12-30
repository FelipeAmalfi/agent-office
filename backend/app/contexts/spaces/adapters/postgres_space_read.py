"""PostgreSQL implementation of the Space access snapshot port."""

from dataclasses import dataclass, field

from app.contexts.spaces.application.ports.spaces import SpaceAccessSnapshot
from app.contexts.spaces.domain.budget import BudgetPreference, Currency
from app.contexts.spaces.domain.membership import MembershipRole, MembershipStatus, SpaceMembership
from app.contexts.spaces.domain.space import Space
from app.shared.infrastructure.postgres.read_transaction import fetch_read_only
from app.shared.kernel.identifiers import PrincipalId, SpaceId

_SPACE = """
SELECT s.id, s.display_name, s.currency, s.limit_minor,
       m.principal_id, m.space_id, m.status, m.role
FROM agent_office.space_membership AS m
JOIN agent_office.space AS s ON s.id = m.space_id
WHERE m.principal_id = %s AND m.space_id = %s AND m.status = 'active'
"""


@dataclass(frozen=True, slots=True)
class PostgresSpaceReadRepository:
    """Trusted configuration; fresh read-only transaction per lookup."""

    conninfo: str = field(repr=False)

    def find_access_snapshot(
        self, principal_id: PrincipalId, space_id: SpaceId
    ) -> SpaceAccessSnapshot | None:
        try:
            if type(principal_id) is not PrincipalId or type(space_id) is not SpaceId:
                return None
            principal_id = PrincipalId(principal_id.value)
            space_id = SpaceId(space_id.value)
            row = fetch_read_only(self.conninfo, _SPACE, (principal_id.value, space_id.value))
            if row is None:
                return None
            sid, name, currency, amount, mid, msid, status, role = row
            space = Space(SpaceId(sid), name, BudgetPreference(Currency(currency), amount))
            membership = SpaceMembership(
                PrincipalId(mid), SpaceId(msid), MembershipStatus(status), MembershipRole(role)
            )
            if (
                space.id != space_id
                or membership.space_id != space_id
                or membership.principal_id != principal_id
                or membership.status is not MembershipStatus.ACTIVE
            ):
                return None
            return SpaceAccessSnapshot(space, membership)
        except (AttributeError, TypeError, ValueError):
            return None
