"""PostgreSQL implementation of the Identity subject binding port."""

from dataclasses import dataclass, field

from app.contexts.identity.application.ports.authentication import SubjectBinding
from app.contexts.identity.domain.federated_identity import FederatedSubject
from app.shared.infrastructure.postgres.read_transaction import fetch_read_only
from app.shared.kernel.identifiers import PrincipalId

_BINDING = """
SELECT issuer, subject, principal_id, active
FROM agent_office.subject_binding
WHERE issuer = %s AND subject = %s AND active IS TRUE
"""


@dataclass(frozen=True, slots=True)
class PostgresSubjectBindingRepository:
    """Trusted configuration; fresh read-only transaction per lookup."""

    conninfo: str = field(repr=False)

    def find_binding(self, subject: FederatedSubject) -> SubjectBinding | None:
        try:
            if type(subject) is not FederatedSubject:
                return None
            subject = FederatedSubject(subject.issuer, subject.subject)
            row = fetch_read_only(self.conninfo, _BINDING, (subject.issuer, subject.subject))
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
