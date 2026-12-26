from pathlib import Path
from typing import cast
from unittest.mock import patch

import psycopg
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from psycopg.conninfo import conninfo_to_dict, make_conninfo
from psycopg.rows import tuple_row

from app.contexts.identity.adapters.postgres_subject_binding import PostgresSubjectBindingRepository
from app.contexts.spaces.adapters.postgres_space_read import PostgresSpaceReadRepository
from app.shared.infrastructure.postgres.read_transaction import PersistenceUnavailable
from app.shared.kernel.identifiers import PrincipalId, SpaceId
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
    repository = cast(PostgresSubjectBindingRepository, services.authenticate.repository)
    fields = conninfo_to_dict(repository.conninfo)
    assert fields["sslmode"] == "verify-full"
    assert fields["sslrootcert"] == trusted["AGENT_OFFICE_DB_CA_FILE"]
    assert fields["gssencmode"] == "disable"
    assert fields["sslcertmode"] == "disable"
    assert fields["require_auth"] == "scram-sha-256"
    assert fields["passfile"] == "/dev/null"
    assert "service" not in fields and "hostaddr" not in fields
    assert trusted["AGENT_OFFICE_DB_PASSWORD"] not in repr(services)
    space_repository = cast(PostgresSpaceReadRepository, services.get_space.repository)
    assert repository is not space_repository
    assert repository.conninfo == space_repository.conninfo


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


@pytest.mark.parametrize(
    ("key", "value", "accepted"),
    [
        ("HOST", "192.0.2.1", True),
        ("HOST", "2001:db8::1", True),
        ("HOST", "database-1.example.test", True),
        ("HOST", "a" * 63 + ".example", True),
        ("HOST", "a" * 64 + ".example", False),
        ("HOST", "db..example", False),
        ("HOST", "-db.example", False),
        ("HOST", "db-.example", False),
        ("HOST", "db.example.", False),
        ("HOST", "fe80::1%eth0", False),
        ("HOST", "db,other", False),
        ("HOST", "db:5432", False),
        ("PORT", "00001", True),
        ("PORT", "65535", True),
        ("PORT", "0", False),
        ("PORT", "65536", False),
        ("PORT", "５４３２", False),
        ("PORT", " 5432", False),
        ("NAME", "_" + "n" * 62, True),
        ("NAME", "n" * 64, False),
        ("READER", "équipe", False),
        ("READER", "1reader", False),
        ("PASSWORD", "synthetic ' quoted \\ value", True),
        ("PASSWORD", "a" * 1024, True),
        ("PASSWORD", "a" * 1025, False),
        ("PASSWORD", "é", False),
        ("PASSWORD", "\n", False),
    ],
    ids=[f"policy-{n:02d}" for n in range(27)],
)
def test_db_config_reader_characterization(
    trusted: dict[str, str], key: str, value: str, accepted: bool
) -> None:
    # Given a configured reader, when a field changes, then the current policy is preserved.
    values = {**trusted, "AGENT_OFFICE_DB_" + key: value}
    with patch("psycopg.connect", side_effect=AssertionError("unexpected connection")) as connect:
        services = load_space_services(values)
    connect.assert_not_called()
    if not accepted:
        assert services is None
        return
    assert services is not None
    repo = cast(PostgresSubjectBindingRepository, services.authenticate.repository)
    assert repo.conninfo == make_conninfo(
        host=values["AGENT_OFFICE_DB_HOST"],
        port=values["AGENT_OFFICE_DB_PORT"],
        dbname=values["AGENT_OFFICE_DB_NAME"],
        user=values["AGENT_OFFICE_DB_READER"],
        password=values["AGENT_OFFICE_DB_PASSWORD"],
        sslmode="verify-full",
        sslrootcert=values["AGENT_OFFICE_DB_CA_FILE"],
        gssencmode="disable",
        sslcertmode="disable",
        require_auth="scram-sha-256",
        passfile="/dev/null",
    )
    assert values["AGENT_OFFICE_DB_PASSWORD"] not in repr(repo)


def test_reader_validates_ca_content_but_writer_path_is_distinct(trusted: dict[str, str]) -> None:
    Path(trusted["AGENT_OFFICE_DB_CA_FILE"]).write_bytes(b"synthetic invalid CA")
    assert load_space_services(trusted) is None


def test_reader_connect_policy_and_ambient_recheck(
    trusted: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    services = load_space_services(trusted)
    assert services is not None
    repo = cast(PostgresSpaceReadRepository, services.get_space.repository)
    principal = PrincipalId.parse("00000000-0000-4000-8000-000000000001")
    space = SpaceId.parse("00000000-0000-4000-8000-000000000002")
    with patch("psycopg.connect", side_effect=psycopg.Error("synthetic driver error")) as connect:
        with pytest.raises(PersistenceUnavailable, match="^Persistence unavailable$"):
            repo.find_access_snapshot(principal, space)
        connect.assert_called_once_with(
            repo.conninfo,
            autocommit=True,
            row_factory=tuple_row,
            connect_timeout=3,
            options="-c statement_timeout=3000 -c lock_timeout=1500 -c search_path=pg_catalog",
        )
        connect.reset_mock()
        monkeypatch.setenv("PG", "synthetic")
        with pytest.raises(PersistenceUnavailable, match="^Persistence unavailable$"):
            repo.find_access_snapshot(principal, space)
        connect.assert_not_called()


def test_run_reader_config_is_distinct_complete_and_offline(trusted: dict[str, str]) -> None:
    from app.contexts.runs.adapters.postgres_run_read import PostgresRunReadRepository
    from app.space_composition import load_run_snapshot_service

    services = load_space_services(trusted)
    assert services is not None
    valid = {
        **trusted,
        "AGENT_OFFICE_RUN_DB_READER": "ao_run_reader",
        "AGENT_OFFICE_RUN_DB_PASSWORD": "synthetic run reader",
    }
    with patch("psycopg.connect", side_effect=AssertionError("unexpected connection")) as connect:
        for alternative in (
            trusted,
            {**trusted, "AGENT_OFFICE_RUN_DB_READER": "ao_run_reader"},
            {**valid, "AGENT_OFFICE_RUN_DB_READER": trusted["AGENT_OFFICE_DB_READER"]},
            {**valid, "AGENT_OFFICE_RUN_DB_WRITER": "ao_run_reader"},
            {**valid, "AGENT_OFFICE_RUN_DB_PASSWORD": ""},
            {**valid, "AGENT_OFFICE_RUN_DB_READER": "invalid role"},
            {**valid, "PGSERVICE": "synthetic"},
            # Service credentials must be checked, not solely caller-provided source.
            {
                **valid,
                "AGENT_OFFICE_DB_READER": "other",
                "AGENT_OFFICE_RUN_DB_READER": trusted["AGENT_OFFICE_DB_READER"],
            },
        ):
            assert load_run_snapshot_service(services, alternative) is None
        assert load_run_snapshot_service(None, valid) is None
        run_service = load_run_snapshot_service(services, valid)
    connect.assert_not_called()
    assert run_service is not None
    repository = cast(PostgresRunReadRepository, run_service.reader)
    fields = conninfo_to_dict(repository.conninfo)
    expected = conninfo_to_dict(
        cast(PostgresSpaceReadRepository, services.get_space.repository).conninfo
    )
    expected.update(user="ao_run_reader", password="synthetic run reader")
    assert fields == expected
    assert valid["AGENT_OFFICE_RUN_DB_PASSWORD"] not in repr(repository)
    assert trusted["AGENT_OFFICE_DB_PASSWORD"] not in repr(repository)


def test_composition_binds_only_the_consumer_capability(trusted: dict[str, str]) -> None:
    with patch("psycopg.connect", side_effect=AssertionError("unexpected connection")) as connect:
        services = load_space_services(trusted)
    connect.assert_not_called()
    assert services is not None
    binding = services.authenticate.repository
    space = services.get_space.repository
    assert binding is not space
    assert callable(getattr(binding, "find_binding", None))
    assert not hasattr(binding, "find_access_snapshot")
    assert callable(getattr(space, "find_access_snapshot", None))
    assert not hasattr(space, "find_binding")
    assert type(binding) is PostgresSubjectBindingRepository
    assert type(space) is PostgresSpaceReadRepository
    assert binding.conninfo == space.conninfo
