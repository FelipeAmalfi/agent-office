"""Distinct opaque identifiers; serialization is explicit."""

from dataclasses import dataclass, field
from typing import Self
from uuid import UUID


@dataclass(frozen=True, slots=True)
class _OpaqueId:
    value: UUID = field(repr=False)

    def __post_init__(self) -> None:
        if type(self.value) is not UUID or self.value.version != 4:
            raise ValueError("Invalid opaque identifier")

    @classmethod
    def parse(cls, value: str) -> Self:
        if type(value) is not str:
            raise ValueError("Invalid opaque identifier")
        try:
            parsed = UUID(value)
        except ValueError:
            raise ValueError("Invalid opaque identifier") from None
        if str(parsed) != value:
            raise ValueError("Invalid opaque identifier")
        return cls(parsed)

    def as_text(self) -> str:
        return str(self.value)


@dataclass(frozen=True, slots=True)
class PrincipalId(_OpaqueId):
    """Identifier for an authenticated identity, not proof of authentication."""


@dataclass(frozen=True, slots=True)
class SpaceId(_OpaqueId):
    """Identifier for a Space; never an access credential."""
