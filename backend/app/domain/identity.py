"""Identity and membership values; the HTTP auth boundary is not wired."""

from dataclasses import dataclass, field
from enum import StrEnum

from app.shared.kernel.identifiers import PrincipalId, SpaceId


@dataclass(frozen=True, slots=True)
class Principal:
    """Identity from a trusted authentication boundary (not yet wired to HTTP).

    Constructing this value does not authenticate anyone. Future transports must
    derive it from verified credentials, never from an actor ID supplied by callers.
    """

    id: PrincipalId = field(repr=False)

    def __post_init__(self) -> None:
        if type(self.id) is not PrincipalId:
            raise ValueError("Invalid principal identity")
        object.__setattr__(self, "id", PrincipalId(self.id.value))


class MembershipRole(StrEnum):
    """Both recognized roles require active membership for reading a Space."""

    OWNER = "owner"
    MEMBER = "member"


class MembershipStatus(StrEnum):
    ACTIVE = "active"
    REVOKED = "revoked"


@dataclass(frozen=True, slots=True)
class SpaceMembership:
    principal_id: PrincipalId = field(repr=False)
    space_id: SpaceId = field(repr=False)
    status: MembershipStatus
    role: MembershipRole

    def __post_init__(self) -> None:
        if type(self.principal_id) is not PrincipalId or type(self.space_id) is not SpaceId:
            raise ValueError("Invalid membership identity")
        if (
            self.status is not MembershipStatus.ACTIVE
            and self.status is not MembershipStatus.REVOKED
        ):
            raise ValueError("Invalid membership status")
        if self.role is not MembershipRole.OWNER and self.role is not MembershipRole.MEMBER:
            raise ValueError("Invalid membership role")
        object.__setattr__(self, "principal_id", PrincipalId(self.principal_id.value))
        object.__setattr__(self, "space_id", SpaceId(self.space_id.value))
