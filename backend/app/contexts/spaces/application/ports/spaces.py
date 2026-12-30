"""Read port owned by application; future adapter must scope query by both IDs."""

from dataclasses import dataclass, field
from typing import Protocol

from app.contexts.spaces.domain.membership import SpaceMembership
from app.contexts.spaces.domain.space import Space
from app.shared.kernel.identifiers import PrincipalId, SpaceId


@dataclass(frozen=True, slots=True)
class SpaceAccessSnapshot:
    """Space and membership from one consistent read of the requested identity/Space."""

    space: Space = field(repr=False)
    membership: SpaceMembership = field(repr=False)


class SpaceReadRepository(Protocol):
    def find_access_snapshot(
        self, principal_id: PrincipalId, space_id: SpaceId
    ) -> SpaceAccessSnapshot | None:
        """Return one scoped snapshot or None, never list other identities/Spaces.

        Future persistence must constrain by both IDs and read membership and
        Space consistently (e.g. a single joined query/transaction), without
        caching a grant across requests. Revocations visible before that query
        must not appear active. The application still verifies returned IDs
        and status. Adapter I/O errors may propagate to the application.
        """
        ...
