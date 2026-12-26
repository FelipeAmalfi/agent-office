"""Trusted, offline configuration of the authenticated Space read boundary."""

import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from os import environ
from pathlib import Path

from cryptography import x509
from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPublicKey
from cryptography.hazmat.primitives.serialization import load_pem_public_key
from psycopg import Error as DatabaseError
from psycopg.conninfo import conninfo_to_dict, make_conninfo

from app.contexts.identity.adapters.jwt_verifier import RS256AccessTokenVerifier
from app.contexts.identity.adapters.postgres_subject_binding import PostgresSubjectBindingRepository
from app.contexts.identity.application.authenticate import Authenticate
from app.contexts.runs.adapters.postgres_run_read import PostgresRunReadRepository
from app.contexts.runs.application.get_run_snapshot import GetRunSnapshot
from app.contexts.spaces.adapters.postgres_space_read import PostgresSpaceReadRepository
from app.contexts.spaces.application.get_space import GetSpace
from app.shared.infrastructure.postgres.config import (
    has_ambient_pg,
    tls_profile,
    valid_host,
    valid_identifier,
    valid_password,
    valid_port,
)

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


def _compose(values: Mapping[str, str]) -> SpaceServices:
    if has_ambient_pg(values) or has_ambient_pg(environ):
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
    host = selected["DB_HOST"]
    if not valid_host(host):
        raise ValueError("Invalid DB host")
    port = selected["DB_PORT"]
    if not valid_port(port):
        raise ValueError("Invalid DB port")
    name, reader = selected["DB_NAME"], selected["DB_READER"]
    if not valid_identifier(name) or not valid_identifier(reader):
        raise ValueError("Invalid DB identifier")
    secret = selected["DB_PASSWORD"]
    if not valid_password(secret):
        raise ValueError("Invalid DB credential")
    # Preserve the existing conninfo option order; the profile is freshly owned.
    profile = tls_profile()
    conninfo = make_conninfo(
        host=host,
        port=port,
        dbname=name,
        user=reader,
        password=secret,
        sslmode=profile.pop("sslmode"),
        sslrootcert=str(ca_path),
        **profile,
    )
    binding = PostgresSubjectBindingRepository(conninfo)
    space = PostgresSpaceReadRepository(conninfo)
    return SpaceServices(Authenticate(verifier, binding), GetSpace(space))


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


def load_run_snapshot_service(
    services: SpaceServices | None, source: Mapping[str, str] | None = None
) -> GetRunSnapshot | None:
    """Optional distinct audited reader; never reuse Space or writer credentials."""
    values = environ if source is None else source
    if services is None or has_ambient_pg(values) or has_ambient_pg(environ):
        return None
    reader = values.get(_PREFIX + "RUN_DB_READER", "")
    password = values.get(_PREFIX + "RUN_DB_PASSWORD", "")
    # Trusted config supplies the actual least-privilege role. A name check alone
    # is not a proof of SQL grants; no writer credentials are loaded here.
    known_writer = values.get(_PREFIX + "RUN_DB_WRITER", "")
    if (
        type(reader) is not str
        or not valid_identifier(reader)
        or type(password) is not str
        or not valid_password(password)
        or reader == values.get(_PREFIX + "DB_READER")
        or reader == known_writer
    ):
        return None
    repo = services.get_space.repository
    if type(repo) is not PostgresSpaceReadRepository:
        return None
    try:
        if conninfo_to_dict(repo.conninfo).get("user") == reader:
            return None
        conninfo = make_conninfo(repo.conninfo, user=reader, password=password)
        return GetRunSnapshot(PostgresRunReadRepository(conninfo))
    except (DatabaseError, KeyError, TypeError, ValueError):
        pass
    return None
