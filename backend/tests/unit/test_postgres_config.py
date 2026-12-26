"""Characterize the writer connection boundary before extracting shared rules."""

from pathlib import Path
from unittest.mock import patch

import psycopg
import pytest
from psycopg.conninfo import make_conninfo

from app.contexts.runs.adapters.postgres_runs import PostgresRunUnitOfWork
from app.contexts.runs.application.ports.runs import RunPermission
from app.contexts.runs.application.run_service import RunOperationFailed
from app.contexts.runs.domain.run import RunId, RunScope
from app.shared.kernel.identifiers import PrincipalId, SpaceId

_SCOPE = RunScope(
    PrincipalId.parse("00000000-0000-4000-8000-000000000001"),
    SpaceId.parse("00000000-0000-4000-8000-000000000002"),
    RunId.parse("00000000-0000-4000-8000-000000000003"),
)


@pytest.fixture
def writer_fields(tmp_path: Path) -> dict[str, str]:
    ca = tmp_path / "synthetic-ca.pem"
    # Writer policy checks an absolute existing file, not CA content.
    ca.write_bytes(b"synthetic invalid CA")
    return {
        "host": "192.0.2.1",
        "port": "5432",
        "dbname": "synthetic_db",
        "user": "synthetic_writer",
        "password": "synthetic credential",
        "sslmode": "verify-full",
        "sslrootcert": str(ca),
        "gssencmode": "disable",
        "sslcertmode": "disable",
        "require_auth": "scram-sha-256",
        "passfile": "/dev/null",
    }


def assert_writer_attempt(conninfo: str, *, accepted: bool) -> None:
    uow = PostgresRunUnitOfWork(conninfo)
    assert conninfo not in repr(uow)
    # No real connection; observe whether the guard permits reaching the driver.
    with patch("psycopg.connect", side_effect=psycopg.Error("synthetic driver error")) as connect:
        with pytest.raises(RunOperationFailed, match="^Run operation failed$"):
            with uow.transaction(_SCOPE, RunPermission.READ):
                pytest.fail("driver failure must not yield a transaction")
        if accepted:
            connect.assert_called_once_with(
                conninfo,
                autocommit=True,
                connect_timeout=3,
                application_name="ao_run_uow",
                options="-c statement_timeout=6000 -c lock_timeout=4500 -c search_path=pg_catalog",
            )
        else:
            connect.assert_not_called()


@pytest.mark.parametrize(
    ("key", "value", "accepted"),
    [
        ("host", "192.0.2.1", True),
        ("host", "2001:db8::1", True),
        ("host", "database-1.example.test", True),
        ("host", "a" * 63 + ".example", True),
        ("host", "a" * 64 + ".example", False),
        ("host", "db..example", False),
        ("host", "-db.example", False),
        ("host", "db-.example", False),
        ("host", "db.example.", False),
        ("host", "fe80::1%eth0", False),
        ("host", "db,other", False),
        ("host", "db:5432", False),
        ("port", "00001", True),
        ("port", "65535", True),
        ("port", "0", False),
        ("port", "65536", False),
        ("port", "５４３２", False),
        ("port", " 5432", False),
        ("dbname", "_" + "n" * 62, True),
        ("dbname", "n" * 64, False),
        ("user", "équipe", False),
        ("user", "1reader", False),
        ("password", "synthetic ' quoted \\ value", True),
        ("password", "a" * 1024, True),
        ("password", "a" * 1025, False),
        ("password", "é", False),
        ("password", "\n", False),
        ("password", "", False),
        ("sslmode", "require", False),
        ("gssencmode", "prefer", False),
        ("sslcertmode", "allow", False),
        ("require_auth", "password", False),
        ("passfile", "/tmp/unused", False),
        ("sslrootcert", "relative.pem", False),
        ("sslrootcert", "/nonexistent", False),
        ("connect_timeout", "9", True),
        ("hostaddr", "192.0.2.2", False),
        ("service", "synthetic_service", False),
    ],
    ids=[f"policy-{n:02d}" for n in range(38)],
)
def test_writer_config_characterization(
    writer_fields: dict[str, str], key: str, value: str, accepted: bool
) -> None:
    # Given opaque trusted conninfo, then the same admission decision must hold.
    assert_writer_attempt(make_conninfo(**{**writer_fields, key: value}), accepted=accepted)


@pytest.mark.parametrize("key", ["password", "require_auth", "passfile", "host", "sslrootcert"])
def test_writer_missing_required_option_rejected(writer_fields: dict[str, str], key: str) -> None:
    del writer_fields[key]
    assert_writer_attempt(make_conninfo(**writer_fields), accepted=False)


def test_writer_nonempty_existing_ca_is_path_only(writer_fields: dict[str, str]) -> None:
    assert_writer_attempt(make_conninfo(**writer_fields), accepted=True)


def test_writer_rejects_ambient_pg_before_driver(
    writer_fields: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    conninfo = make_conninfo(**writer_fields)
    monkeypatch.setenv("PG", "synthetic")
    assert_writer_attempt(conninfo, accepted=False)
