"""Application-owned token verification and trusted identity binding ports."""

from dataclasses import dataclass, field
from typing import Protocol

from app.contexts.identity.domain.federated_identity import FederatedSubject
from app.shared.kernel.identifiers import PrincipalId


class InvalidCredential(Exception):
    """No claim or credential detail escapes token verification."""

    def __init__(self) -> None:
        super().__init__("Invalid credential")


class TokenVerifier(Protocol):
    def verify(self, token: str) -> FederatedSubject:
        """Return only an issuer/subject verified against trusted configuration.

        Invalid tokens raise InvalidCredential. The verifier cannot provision a
        principal, accept caller actor IDs, or authorize a Space.
        """
        ...


@dataclass(frozen=True, slots=True)
class SubjectBinding:
    """Trusted pre-existing association, not a claim supplied by a token."""

    subject: FederatedSubject = field(repr=False)
    principal_id: PrincipalId = field(repr=False)
    active: bool

    def __post_init__(self) -> None:
        if (
            type(self.subject) is not FederatedSubject
            or type(self.principal_id) is not PrincipalId
            or type(self.active) is not bool
        ):
            raise ValueError("Invalid identity binding")
        object.__setattr__(
            self, "subject", FederatedSubject(self.subject.issuer, self.subject.subject)
        )
        object.__setattr__(self, "principal_id", PrincipalId(self.principal_id.value))


class SubjectBindingRepository(Protocol):
    def find_binding(self, subject: FederatedSubject) -> SubjectBinding | None:
        """Lookup exactly (issuer, subject) from a trusted identity registry.

        No auto-provisioning, caller-chosen IDs, subject-only fallbacks, or
        cached grants. An inactive/absent mapping is not authenticated.
        """
        ...
