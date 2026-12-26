"""Retrieve one Space only with current matching active membership."""

from dataclasses import dataclass, field

from app.contexts.identity.domain.principal import Principal
from app.contexts.spaces.application.ports.spaces import SpaceAccessSnapshot, SpaceReadRepository
from app.contexts.spaces.domain.authorization import can_read_space
from app.contexts.spaces.domain.membership import SpaceMembership
from app.contexts.spaces.domain.space import Space
from app.shared.kernel.identifiers import PrincipalId, SpaceId


class SpaceUnavailable(Exception):
    """Object is not available to the caller, without distinguishing why."""

    def __init__(self) -> None:
        super().__init__("Space unavailable")


class SpaceLookupFailed(Exception):
    """Operational failure; no adapter details exposed."""

    def __init__(self) -> None:
        super().__init__("Space lookup failed")


def _copy_request(principal: Principal | None, space_id: SpaceId) -> tuple[Principal, SpaceId]:
    if type(principal) is not Principal or type(space_id) is not SpaceId:
        raise ValueError("Invalid request")
    return Principal(principal.id), SpaceId(space_id.value)


def _authorized_space_copy(
    principal: Principal, space_id: SpaceId, snapshot: SpaceAccessSnapshot | None
) -> Space:
    if (
        type(snapshot) is not SpaceAccessSnapshot
        or type(snapshot.membership) is not SpaceMembership
    ):
        raise ValueError("Invalid snapshot")
    grant = snapshot.membership
    if not can_read_space(principal, space_id, grant):
        raise ValueError("Unavailable")
    # Do not compare or return adapter-owned values. Inspect and reconstruct
    # nested values using exact types and constructors, then compare safe IDs.
    if type(snapshot.space) is not Space:
        raise ValueError("Invalid snapshot")
    source = snapshot.space
    result = Space(source.id, source.display_name, source.budget)
    if result.id != space_id:
        raise ValueError("Unavailable")
    return result


@dataclass(frozen=True, slots=True)
class GetSpace:
    repository: SpaceReadRepository = field(repr=False)

    def execute(self, principal: Principal | None, space_id: SpaceId) -> Space:
        """Accept a trusted principal from a future auth boundary, not a caller actor ID."""
        try:
            identity, target = _copy_request(principal, space_id)
        except (AttributeError, ValueError, TypeError):
            request_valid = False
        else:
            request_valid = True
        if not request_valid:
            raise SpaceUnavailable() from None

        try:
            # Separate copies are passed to the port; the expected IDs stay local.
            snapshot = self.repository.find_access_snapshot(
                PrincipalId(identity.id.value), SpaceId(target.value)
            )
        except Exception:
            lookup_failed = True
            snapshot = None
        else:
            lookup_failed = False
        if lookup_failed:
            raise SpaceLookupFailed() from None

        try:
            return _authorized_space_copy(identity, target, snapshot)
        except (AttributeError, ValueError, TypeError):
            pass
        # Raise outside exception handling so invalid adapter data or validation
        # details are not attached to caller-facing exceptions.
        raise SpaceUnavailable() from None
