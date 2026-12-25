"""Trusted, offline configuration of the authenticated Space read boundary."""

import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from ipaddress import ip_address
from os import environ
from pathlib import Path

from cryptography import x509
from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPublicKey
from cryptography.hazmat.primitives.serialization import load_pem_public_key
from psycopg import Error as DatabaseError
from psycopg.conninfo import make_conninfo

from app.adapters.jwt_verifier import RS256AccessTokenVerifier
from app.adapters.postgres_read import PostgresReadRepository
from app.application.authenticate import Authenticate
from app.application.get_space import GetSpace

_PREFIX = "AGENT_OFFICE_"
_REQUIRED = (
    "AUTH_ISSUER",
    "AUTH_AUDIENCE",
    "AUTH_CLIENT_ID",
    "AUTH_KEY_ID",
    "AUTH_PUBLIC_KEY_FILE",
    "DB_HOST",
    "DB_PORT",
    "DB_NAME",
    "DB_READER",
    "DB_PASSWORD",
    "DB_CA_FILE",
)
_IDENTIFIER = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,62}")
_DNS = re.compile(r"[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?")
_PUBLIC_KEY = re.compile(
    rb"-----BEGIN PUBLIC KEY-----\r?\n[A-Za-z0-9+/=\r\n]+-----END PUBLIC KEY-----\r?\n?"
)


@dataclass(frozen=True, slots=True)
class SpaceServices:
    authenticate: Authenticate = field(repr=False)
    get_space: GetSpace = field(repr=False)


def _file(value: str, limit: int) -> tuple[Path, bytes]:
    path = Path(value)
    if not path.is_absolute() or not path.is_file():
        raise ValueError("Invalid trusted file")
    with path.open("rb") as handle:
        data = handle.read(limit + 1)
    if not 1 <= len(data) <= limit:
        raise ValueError("Invalid trusted file")
    return path, data


def _host(value: str) -> str:
    if "%" in value:
        raise ValueError("Invalid DB host")
    try:
        ip_address(value)
    except ValueError:
        if not _DNS.fullmatch(value) or any(
            not label or len(label) > 63 or label.startswith("-") or label.endswith("-")
            for label in value.split(".")
        ):
            raise ValueError("Invalid DB host") from None
    return value


def _compose(values: Mapping[str, str]) -> SpaceServices:
    if any(key.startswith("PG") for key in values) or any(key.startswith("PG") for key in environ):
        raise ValueError("Ambient database configuration forbidden")
    selected = {key: values.get(_PREFIX + key, "") for key in _REQUIRED}
    if any(type(value) is not str or not value for value in selected.values()):
        raise ValueError("Incomplete configuration")
    _, pem = _file(selected["AUTH_PUBLIC_KEY_FILE"], 4096)
    if not _PUBLIC_KEY.fullmatch(pem):
        raise ValueError("Unsupported public key format")
    public_key = load_pem_public_key(pem)
    if not isinstance(public_key, RSAPublicKey):
        raise ValueError("Unsupported public key")
    verifier = RS256AccessTokenVerifier(
        selected["AUTH_ISSUER"],
        selected["AUTH_AUDIENCE"],
        selected["AUTH_CLIENT_ID"],
        selected["AUTH_KEY_ID"],
        public_key,
    )
    ca_path, ca_pem = _file(selected["DB_CA_FILE"], 65536)
    if b"PRIVATE KEY" in ca_pem:
        raise ValueError("Invalid trusted CA")
    certificates = x509.load_pem_x509_certificates(ca_pem)
    if not certificates or not all(
        cert.extensions.get_extension_for_class(x509.BasicConstraints).value.ca
        for cert in certificates
    ):
        raise ValueError("Invalid trusted CA")
    host = _host(selected["DB_HOST"])
    port = selected["DB_PORT"]
    if not re.fullmatch(r"[0-9]{1,5}", port) or not 1 <= int(port) <= 65535:
        raise ValueError("Invalid DB port")
    name, reader = selected["DB_NAME"], selected["DB_READER"]
    if not _IDENTIFIER.fullmatch(name) or not _IDENTIFIER.fullmatch(reader):
        raise ValueError("Invalid DB identifier")
    secret = selected["DB_PASSWORD"]
    if len(secret) > 1024 or any(ord(char) < 32 or ord(char) > 126 for char in secret):
        raise ValueError("Invalid DB credential")
    conninfo = make_conninfo(
        host=host,
        port=port,
        dbname=name,
        user=reader,
        password=secret,
        sslmode="verify-full",
        sslrootcert=str(ca_path),
        gssencmode="disable",
        sslcertmode="disable",
        require_auth="scram-sha-256",
        passfile="/dev/null",
    )
    repo = PostgresReadRepository(conninfo)
    return SpaceServices(Authenticate(verifier, repo), GetSpace(repo))


def load_space_services(source: Mapping[str, str] | None = None) -> SpaceServices | None:
    """Complete validated config only. Liveness remains available otherwise."""
    try:
        return _compose(environ if source is None else source)
    except (
        OSError,
        ValueError,
        TypeError,
        UnsupportedAlgorithm,
        DatabaseError,
        x509.ExtensionNotFound,
    ):
        pass
    return None
