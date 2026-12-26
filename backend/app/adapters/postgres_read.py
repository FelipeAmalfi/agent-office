"""PostgreSQL implementation of two application-owned read ports."""

from dataclasses import dataclass, field
from os import environ
from typing import Any, LiteralString

import psycopg
from psycopg.rows import tuple_row

from app.adapters.postgres_config import has_ambient_pg
from app.application.ports.authentication import SubjectBinding
from app.application.ports.spaces import SpaceAccessSnapshot
from app.domain.budget import BudgetPreference, Currency
from app.domain.federated_identity import FederatedSubject
from app.domain.identifiers import PrincipalId, SpaceId
from app.domain.identity import MembershipRole, MembershipStatus, SpaceMembership
from app.domain.space import Space


class PersistenceUnavailable(Exception):
    """Sanitized database failure, without connection or row details."""

    def __init__(self) -> None:
        super().__init__("Persistence unavailable")


_SPACE = """
SELECT s.id, s.display_name, s.currency, s.limit_minor,
       m.principal_id, m.space_id, m.status, m.role
FROM agent_office.space_membership AS m
JOIN agent_office.space AS s ON s.id = m.space_id
WHERE m.principal_id = %s AND m.space_id = %s AND m.status = 'active'
"""
_BINDING = """
SELECT issuer, subject, principal_id, active
FROM agent_office.subject_binding
WHERE issuer = %s AND subject = %s AND active IS TRUE
"""


def fetch_read_only(
    conninfo: str, query: LiteralString, args: tuple[object, ...]
) -> tuple[Any, ...] | None:
    if has_ambient_pg(environ):
        raise PersistenceUnavailable()
    try:
        with (
            psycopg.connect(
                conninfo,
                autocommit=True,
                row_factory=tuple_row,
                connect_timeout=3,
                options=(
                    "-c statement_timeout=3000 -c lock_timeout=1500 -c search_path=pg_catalog"
                ),
            ) as connection,
            connection.transaction(),
        ):
            connection.execute("SET TRANSACTION ISOLATION LEVEL READ COMMITTED, READ ONLY")
            return connection.execute(query, args).fetchone()
    except psycopg.Error:
        pass
    raise PersistenceUnavailable() from None


@dataclass(frozen=True, slots=True)
class PostgresReadRepository:
    """Trusted composition config only; never expose or log connection settings.

    No connection is opened until a lookup; a fresh read-only transaction per
    request prevents a stale snapshot or grant cache crossing requests.
    """

    conninfo: str = field(repr=False)

    def _fetch_one(self, query: LiteralString, args: tuple[object, ...]) -> tuple[Any, ...] | None:
        return fetch_read_only(self.conninfo, query, args)

    def find_access_snapshot(
        self, principal_id: PrincipalId, space_id: SpaceId
    ) -> SpaceAccessSnapshot | None:
        try:
            if type(principal_id) is not PrincipalId or type(space_id) is not SpaceId:
                return None
            principal_id = PrincipalId(principal_id.value)
            space_id = SpaceId(space_id.value)
            row = self._fetch_one(_SPACE, (principal_id.value, space_id.value))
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

    def find_binding(self, subject: FederatedSubject) -> SubjectBinding | None:
        try:
            if type(subject) is not FederatedSubject:
                return None
            subject = FederatedSubject(subject.issuer, subject.subject)
            row = self._fetch_one(_BINDING, (subject.issuer, subject.subject))
            if row is None:
                return None
            issuer, external_subject, principal, active = row
            binding = SubjectBinding(
                FederatedSubject(issuer, external_subject), PrincipalId(principal), active
            )
            if binding.subject != subject or binding.active is not True:
                return None
            return binding
        except (AttributeError, TypeError, ValueError):
            return None
