"""Deny-by-default policy for reading exactly one Space."""

from app.contexts.identity.domain.principal import Principal
from app.contexts.spaces.domain.membership import MembershipRole, MembershipStatus, SpaceMembership
from app.shared.kernel.identifiers import SpaceId


def can_read_space(
    principal: Principal | None,
    requested_space_id: SpaceId,
    membership: SpaceMembership | None,
) -> bool:
    """Revalidate even exact dataclass instances before comparing opaque IDs."""
    if (
        type(principal) is not Principal
        or type(requested_space_id) is not SpaceId
        or type(membership) is not SpaceMembership
    ):
        return False
    try:
        identity = Principal(principal.id)
        target = SpaceId(requested_space_id.value)
        grant = SpaceMembership(
            membership.principal_id, membership.space_id, membership.status, membership.role
        )
    except (AttributeError, ValueError, TypeError):
        return False
    return (
        grant.status is MembershipStatus.ACTIVE
        and (grant.role is MembershipRole.MEMBER or grant.role is MembershipRole.OWNER)
        and grant.principal_id == identity.id
        and grant.space_id == target
    )
