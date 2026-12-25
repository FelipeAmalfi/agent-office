"""Startup configuration; no secret acquisition or external effects."""

from collections.abc import Mapping
from dataclasses import dataclass
from os import environ
from urllib.parse import urlsplit


def _validate_origin(origin: str) -> None:
    """Accept explicit HTTP(S) origins, never a wildcard or credentials."""
    try:
        parts = urlsplit(origin)
        # Reading port validates its syntax and valid range.
        _ = parts.port
    except ValueError:
        raise ValueError("Invalid CORS origin") from None
    if (
        parts.scheme not in {"http", "https"}
        or not parts.hostname
        or parts.username is not None
        or parts.password is not None
        or parts.path
        or parts.query
        or parts.fragment
        or "?" in origin
        or "#" in origin
        or "*" in origin
        or any(char.isspace() for char in origin)
        or "\\" in origin
        or origin.endswith(":")
    ):
        raise ValueError("Invalid CORS origin")


@dataclass(frozen=True, slots=True)
class Settings:
    """Defaults support local development without accepting cross-site requests."""

    allowed_origins: tuple[str, ...] = ()
    expose_docs: bool = False

    def __post_init__(self) -> None:
        for origin in self.allowed_origins:
            _validate_origin(origin)

    @classmethod
    def from_environment(cls, source: Mapping[str, str] | None = None) -> "Settings":
        values = environ if source is None else source
        raw_origins = values.get("AGENT_OFFICE_ALLOWED_ORIGINS", "")
        origins = tuple(item.strip() for item in raw_origins.split(",") if item.strip())
        raw_docs = values.get("AGENT_OFFICE_EXPOSE_DOCS", "false").strip().lower()
        if raw_docs not in {"true", "false"}:
            raise ValueError("AGENT_OFFICE_EXPOSE_DOCS must be true or false")
        return cls(allowed_origins=origins, expose_docs=raw_docs == "true")
