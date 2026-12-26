"""Identity's authenticated principal value; construction alone is not authentication."""

from dataclasses import dataclass, field

from app.shared.kernel.identifiers import PrincipalId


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
