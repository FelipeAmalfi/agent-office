"""Verified issuer/subject values; neither is an internal principal or credential."""

from dataclasses import dataclass, field
from urllib.parse import urlsplit


def validate_issuer(value: str) -> None:
    """Exact, bounded HTTPS issuer identifier; validation does not perform I/O."""
    if (
        type(value) is not str
        or not 1 <= len(value) <= 512
        or any(not 33 <= ord(char) <= 126 for char in value)
        or "\\" in value
        or "?" in value
        or "#" in value
    ):
        raise ValueError("Invalid issuer identifier")
    try:
        parsed = urlsplit(value)
        _ = parsed.port
    except ValueError:
        raise ValueError("Invalid issuer identifier") from None
    if (
        not value.startswith("https://")
        or not parsed.hostname
        or parsed.username is not None
        or parsed.password is not None
        or parsed.netloc.endswith(":")
    ):
        raise ValueError("Invalid issuer identifier")


def validate_identifier(value: str, *, max_length: int = 255) -> None:
    """Strict bounded, case-sensitive, printable ASCII identifiers."""
    if (
        type(value) is not str
        or not 1 <= len(value) <= max_length
        or any(not 33 <= ord(char) <= 126 for char in value)
    ):
        raise ValueError("Invalid identifier")


@dataclass(frozen=True, slots=True)
class FederatedSubject:
    """Issuer + subject from a successfully verified token; not authentication alone."""

    issuer: str = field(repr=False)
    subject: str = field(repr=False)

    def __post_init__(self) -> None:
        validate_issuer(self.issuer)
        validate_identifier(self.subject)
