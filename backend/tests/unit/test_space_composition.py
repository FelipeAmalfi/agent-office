from pathlib import Path
from typing import cast

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from psycopg.conninfo import conninfo_to_dict

from app.adapters.postgres_read import PostgresReadRepository
from app.space_composition import load_space_services
from scripts.test_postgres import generate_tls


@pytest.fixture
def trusted(tmp_path: Path) -> dict[str, str]:
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public = tmp_path / "issuer.pem"
    public.write_bytes(
        key.public_key().public_bytes(
            serialization.Encoding.PEM,
            serialization.PublicFormat.SubjectPublicKeyInfo,
        )
    )
    ca = generate_tls(tmp_path)
    return {
        "AGENT_OFFICE_AUTH_ISSUER": "https://issuer.example.test",
        "AGENT_OFFICE_AUTH_AUDIENCE": "agent-office-api",
        "AGENT_OFFICE_AUTH_CLIENT_ID": "synthetic-client",
        "AGENT_OFFICE_AUTH_KEY_ID": "synthetic-key",
        "AGENT_OFFICE_AUTH_PUBLIC_KEY_FILE": str(public),
        "AGENT_OFFICE_DB_HOST": "127.0.0.1",
        "AGENT_OFFICE_DB_PORT": "5432",
        "AGENT_OFFICE_DB_NAME": "ao_disposable",
        "AGENT_OFFICE_DB_READER": "ao_test_reader",
        "AGENT_OFFICE_DB_PASSWORD": "synthetic data only",
        "AGENT_OFFICE_DB_CA_FILE": str(ca),
    }


def test_complete_config_is_tls_only_and_not_eager(trusted: dict[str, str]) -> None:
    services = load_space_services(trusted)
    assert services is not None
    repository = cast(PostgresReadRepository, services.authenticate.repository)
    fields = conninfo_to_dict(repository.conninfo)
    assert fields["sslmode"] == "verify-full"
    assert fields["sslrootcert"] == trusted["AGENT_OFFICE_DB_CA_FILE"]
    assert fields["gssencmode"] == "disable"
    assert fields["sslcertmode"] == "disable"
    assert fields["require_auth"] == "scram-sha-256"
    assert fields["passfile"] == "/dev/null"
    assert "service" not in fields and "hostaddr" not in fields
    assert trusted["AGENT_OFFICE_DB_PASSWORD"] not in repr(services)
    assert repository is services.get_space.repository


@pytest.mark.parametrize(
    "bad",
    [
        {"AGENT_OFFICE_DB_HOST": "/tmp"},
        {"AGENT_OFFICE_DB_HOST": "a,b"},
        {"AGENT_OFFICE_DB_HOST": "host:5432"},
        {"AGENT_OFFICE_DB_PORT": "65536"},
        {"AGENT_OFFICE_DB_READER": "invalid role"},
        {"AGENT_OFFICE_DB_NAME": ""},
        {"AGENT_OFFICE_DB_PASSWORD": ""},
        {"AGENT_OFFICE_AUTH_PUBLIC_KEY_FILE": "relative"},
        {"AGENT_OFFICE_DB_CA_FILE": "/nonexistent"},
        {"PGHOSTADDR": "192.0.2.1"},
        {"PGSERVICE": "misdirected"},
        {"PGPASSFILE": "/some/file"},
        {"PGOPTIONS": "-c statement_timeout=0"},
        {"PGSSLMODE": "disable"},
    ],
)
def test_rejects_invalid_or_ambient_config(trusted: dict[str, str], bad: dict[str, str]) -> None:
    assert load_space_services({**trusted, **bad}) is None


def test_private_key_and_trailing_material_denied(trusted: dict[str, str]) -> None:
    public = Path(trusted["AGENT_OFFICE_AUTH_PUBLIC_KEY_FILE"])
    original = public.read_bytes()
    public.write_bytes(original + original)
    assert load_space_services(trusted) is None
    public.write_bytes(
        rsa.generate_private_key(public_exponent=65537, key_size=2048).private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
    )
    assert load_space_services(trusted) is None


def test_ambient_redirect_rejected_even_with_explicit_source(
    trusted: dict[str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("PGHOSTADDR", "192.0.2.1")
    assert load_space_services(trusted) is None
