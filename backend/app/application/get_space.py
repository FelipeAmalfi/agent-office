"""Retrieve one Space only with current matching active membership."""

from dataclasses import dataclass, field

from app.application.ports.spaces import SpaceAccessSnapshot, SpaceReadRepository
from app.domain.authorization import can_read_space
from app.domain.identifiers import PrincipalId, SpaceId
from app.domain.identity import Principal
from app.domain.space import Space


class SpaceUnavailable(Exception):
    """Object is not available to the caller, without distinguishing why."""

    def __init__(self) -> None:
        super().__init__("Space unavailable")


class SpaceLookupFailed(Exception):
    """Operational failure; no adapter details exposed."""

    def __init__(self) -> None:
        super().__init__("Space lookup failed")


@dataclass(frozen=True, slots=True)
class GetSpace:
    repository: SpaceReadRepository = field(repr=False)

    def execute(self, principal: Principal | None, space_id: SpaceId) -> Space:
        """Accept a trusted principal from a future auth boundary, not a caller actor ID."""
        if (
            type(principal) is not Principal
            or type(principal.id) is not PrincipalId
            or type(space_id) is not SpaceId
        ):
            raise SpaceUnavailable()
        try:
            snapshot = self.repository.find_access_snapshot(principal.id, space_id)
        except Exception:
            # Discard adapter exception context; no identifiers or details leave this boundary.
            lookup_failed = True
            snapshot = None
        else:
            lookup_failed = False
        if lookup_failed:
            raise SpaceLookupFailed() from None
        if (
            type(snapshot) is not SpaceAccessSnapshot
            or not can_read_space(principal, space_id, snapshot.membership)
            or type(snapshot.space) is not Space
            or type(snapshot.space.id) is not SpaceId
            or snapshot.space.id != space_id
        ):
            raise SpaceUnavailable()
        return snapshot.space
