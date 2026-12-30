"""Pure validation of the common trusted PostgreSQL connection profile."""

import re
from collections.abc import Iterable
from ipaddress import ip_address

_IDENTIFIER = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,62}")
_DNS = re.compile(r"[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?")
_PORT = re.compile(r"[0-9]{1,5}")


def valid_host(value: str) -> bool:
    if "%" in value:
        return False
    try:
        ip_address(value)
    except ValueError:
        return _DNS.fullmatch(value) is not None and all(
            label and len(label) <= 63 and not label.startswith("-") and not label.endswith("-")
            for label in value.split(".")
        )
    return True


def valid_port(value: str) -> bool:
    return _PORT.fullmatch(value) is not None and 1 <= int(value) <= 65535


def valid_identifier(value: str) -> bool:
    return _IDENTIFIER.fullmatch(value) is not None


def valid_password(value: str) -> bool:
    return 1 <= len(value) <= 1024 and all(32 <= ord(char) <= 126 for char in value)


def tls_profile() -> dict[str, str]:
    """Return fresh explicit options, with no ambient authentication fallback."""
    return {
        "sslmode": "verify-full",
        "gssencmode": "disable",
        "sslcertmode": "disable",
        "require_auth": "scram-sha-256",
        "passfile": "/dev/null",
    }


def has_ambient_pg(keys: Iterable[str]) -> bool:
    return any(key.startswith("PG") for key in keys)
