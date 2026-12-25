"""Deny-by-default policy for reading exactly one Space."""

from app.domain.identifiers import PrincipalId, SpaceId
from app.domain.identity import MembershipRole, MembershipStatus, Principal, SpaceMembership


def can_read_space(
    principal: Principal | None,
    requested_space_id: SpaceId,
    membership: SpaceMembership | None,
) -> bool:
    return (
        type(principal) is Principal
        and type(principal.id) is PrincipalId
        and type(requested_space_id) is SpaceId
        and type(membership) is SpaceMembership
        and type(membership.principal_id) is PrincipalId
        and type(membership.space_id) is SpaceId
        and membership.status is MembershipStatus.ACTIVE
        and type(membership.role) is MembershipRole
        and membership.role in (MembershipRole.MEMBER, MembershipRole.OWNER)
        and membership.principal_id == principal.id
        and membership.space_id == requested_space_id
    )
