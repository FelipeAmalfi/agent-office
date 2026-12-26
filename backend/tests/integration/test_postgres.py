"""Real PostgreSQL migration and adapter checks using synthetic records only."""

import json
import os
import secrets
import selectors
import shutil
import signal
import socket
import subprocess
import sys
import time
from collections.abc import Generator, Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path
from typing import Literal, LiteralString, cast

import httpx
import jwt
import psycopg
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from psycopg import sql
from psycopg.conninfo import make_conninfo

from app.config import Settings
from app.contexts.identity.adapters.postgres_subject_binding import PostgresSubjectBindingRepository
from app.contexts.identity.domain.federated_identity import FederatedSubject
from app.contexts.identity.domain.principal import Principal
from app.contexts.runs.adapters.postgres_runs import PostgresRunUnitOfWork
from app.contexts.runs.application.durable_runs import DurableRunService
from app.contexts.runs.application.ports.runs import RunPermission
from app.contexts.runs.application.run_service import RunOperationFailed, RunService, RunUnavailable
from app.contexts.runs.domain.run import (
    Evidence,
    EvidenceKind,
    Run,
    RunConflict,
    RunId,
    RunScope,
    RunStatus,
    Task,
    WorkerId,
    Workflow,
)
from app.contexts.spaces.adapters.postgres_space_read import PostgresSpaceReadRepository
from app.contexts.spaces.application.get_space import GetSpace, SpaceUnavailable
from app.contexts.spaces.domain.budget import MAX_BUDGET_MINOR, BudgetPreference, Currency
from app.main import create_app
from app.shared.infrastructure.postgres.read_transaction import PersistenceUnavailable
from app.shared.kernel.identifiers import PrincipalId, SpaceId
from scripts.test_postgres import generate_tls

pytestmark = pytest.mark.postgres
_MIGRATIONS = Path(__file__).resolve().parents[2] / "migrations"
ALICE = PrincipalId.parse("11111111-1111-4111-8111-111111111111")
BOB = PrincipalId.parse("22222222-2222-4222-8222-222222222222")
SPACE_A = SpaceId.parse("33333333-3333-4333-8333-333333333333")
SPACE_B = SpaceId.parse("44444444-4444-4444-8444-444444444444")
ISSUER_A = "https://issuer-a.example.test"
ISSUER_B = "https://issuer-b.example.test"
SUBJECT = "synthetic-subject"


@pytest.fixture(scope="module")
def connections() -> Iterator[tuple[psycopg.Connection, str]]:
    port = os.environ.get("AO_PG_TEST_PORT")
    admin = os.environ.get("AO_PG_ADMIN_SECRET")
    reader = os.environ.get("AO_PG_READER_SECRET")
    ca = os.environ.get("AO_PG_CA_FILE")
    if not (port and admin and reader and ca and os.environ.get("AO_PG_REQUIRED") == "1"):
        if os.environ.get("AO_PG_REQUIRED") == "1":
            pytest.fail("Required disposable PostgreSQL fixture configuration absent")
        pytest.skip("Run scripts/test_postgres.py for the real PostgreSQL suite")
    assert port.isdecimal() and 1024 <= int(port) <= 65535
    base = {
        "host": "127.0.0.1",
        "port": port,
        "dbname": "ao_disposable",
        "connect_timeout": "3",
        "sslmode": "verify-full",
        "sslrootcert": ca,
        "gssencmode": "disable",
        "sslcertmode": "disable",
        "require_auth": "scram-sha-256",
        "passfile": "/dev/null",
    }
    with psycopg.connect(
        make_conninfo(**base, user="ao_test_admin", password=admin), autocommit=True
    ) as connection:
        # Refuse existing schemas or roles; do not drop an arbitrary database.
        assert connection.info.server_version // 10000 == 17
        assert connection.execute("SELECT to_regnamespace('agent_office') IS NULL").fetchone() == (
            True,
        )
        connection.execute(
            sql.SQL(
                "CREATE ROLE ao_test_reader LOGIN PASSWORD {} NOSUPERUSER NOCREATEDB NOCREATEROLE"
            ).format(sql.Literal(reader))
        )
        try:
            yield connection, make_conninfo(**base, user="ao_test_reader", password=reader)
        finally:
            connection.execute("DROP ROLE ao_test_reader")


def migrate(connection: psycopg.Connection, direction: Literal["up", "down"]) -> None:
    path = _MIGRATIONS / f"0001_identity_space.{direction}.sql"
    connection.execute(cast(LiteralString, path.read_text()))


@pytest.fixture
def db(
    connections: tuple[psycopg.Connection, str],
) -> Iterator[tuple[psycopg.Connection, PostgresSpaceReadRepository]]:
    admin, conninfo = connections
    migrate(admin, "up")
    try:
        admin.execute("GRANT USAGE ON SCHEMA agent_office TO ao_test_reader")
        admin.execute("GRANT SELECT ON ALL TABLES IN SCHEMA agent_office TO ao_test_reader")
        for principal in (ALICE, BOB):
            admin.execute("INSERT INTO agent_office.principal VALUES (%s)", (principal.value,))
        admin.execute(
            "INSERT INTO agent_office.space VALUES "
            "(%s, 'Space A', 'BRL', 0), (%s, 'Space B', 'USD', %s)",
            (SPACE_A.value, SPACE_B.value, MAX_BUDGET_MINOR),
        )
        admin.execute(
            "INSERT INTO agent_office.space_membership VALUES "
            "(%s, %s, 'active', 'owner'), (%s, %s, 'active', 'member'), "
            "(%s, %s, 'revoked', 'member')",
            (ALICE.value, SPACE_A.value, BOB.value, SPACE_B.value, ALICE.value, SPACE_B.value),
        )
        admin.execute(
            "INSERT INTO agent_office.subject_binding VALUES "
            "(%s, %s, %s, true), (%s, %s, %s, true)",
            (ISSUER_A, SUBJECT, ALICE.value, ISSUER_B, SUBJECT, BOB.value),
        )
        yield admin, PostgresSpaceReadRepository(conninfo)
    finally:
        migrate(admin, "down")
        assert admin.execute("SELECT to_regnamespace('agent_office') IS NULL").fetchone() == (True,)


def test_migration_roundtrip(connections: tuple[psycopg.Connection, str]) -> None:
    admin, _ = connections
    for _ in range(2):
        migrate(admin, "up")
        assert admin.execute("SELECT to_regclass('agent_office.space') IS NOT NULL").fetchone() == (
            True,
        )
        migrate(admin, "down")
        assert admin.execute("SELECT to_regnamespace('agent_office') IS NULL").fetchone() == (True,)


def test_scoped_snapshot_and_budget(
    db: tuple[psycopg.Connection, PostgresSpaceReadRepository],
) -> None:
    _, repo = db
    assert GetSpace(repo).execute(Principal(ALICE), SPACE_A).budget == BudgetPreference(
        Currency.BRL, 0
    )
    assert GetSpace(repo).execute(Principal(BOB), SPACE_B).budget == BudgetPreference(
        Currency.USD, MAX_BUDGET_MINOR
    )
    for principal, space in ((ALICE, SPACE_B), (BOB, SPACE_A)):
        assert repo.find_access_snapshot(principal, space) is None
        with pytest.raises(SpaceUnavailable, match="^Space unavailable$"):
            GetSpace(repo).execute(Principal(principal), space)


def test_revocation_transaction_visibility(
    db: tuple[psycopg.Connection, PostgresSpaceReadRepository],
) -> None:
    admin, repo = db
    with admin.transaction():
        admin.execute(
            "UPDATE agent_office.space_membership SET status='revoked' "
            "WHERE principal_id=%s AND space_id=%s",
            (ALICE.value, SPACE_A.value),
        )
        # A previous committed snapshot is visible until the writer commits.
        assert repo.find_access_snapshot(ALICE, SPACE_A) is not None
    assert repo.find_access_snapshot(ALICE, SPACE_A) is None
    with admin.transaction(force_rollback=True):
        admin.execute(
            "UPDATE agent_office.space_membership SET status='active' "
            "WHERE principal_id=%s AND space_id=%s",
            (ALICE.value, SPACE_A.value),
        )
    assert repo.find_access_snapshot(ALICE, SPACE_A) is None


def test_binding_exact_pair_and_revocation(
    db: tuple[psycopg.Connection, PostgresSpaceReadRepository],
) -> None:
    admin, space_repo = db
    repo = PostgresSubjectBindingRepository(space_repo.conninfo)
    alice = repo.find_binding(FederatedSubject(ISSUER_A, SUBJECT))
    bob = repo.find_binding(FederatedSubject(ISSUER_B, SUBJECT))
    assert alice is not None and alice.principal_id == ALICE
    assert bob is not None and bob.principal_id == BOB
    for issuer, external in (
        (ISSUER_A.upper().replace("HTTPS://", "https://"), SUBJECT),
        (ISSUER_A, SUBJECT.upper()),
        (ISSUER_A, "'OR'1'='1"),
        (ISSUER_A + "/", SUBJECT),
    ):
        assert repo.find_binding(FederatedSubject(issuer, external)) is None
    admin.execute(
        "UPDATE agent_office.subject_binding SET active=false WHERE issuer=%s AND subject=%s",
        (ISSUER_A, SUBJECT),
    )
    assert repo.find_binding(FederatedSubject(ISSUER_A, SUBJECT)) is None
    assert repo.find_binding(FederatedSubject(ISSUER_B, SUBJECT)) is not None


@pytest.mark.parametrize(
    ("statement", "args", "error"),
    [
        (
            "INSERT INTO agent_office.principal VALUES (%s)",
            ("00000000-0000-0000-0000-000000000000",),
            psycopg.errors.CheckViolation,
        ),
        ("UPDATE agent_office.space SET currency='EUR'", (), psycopg.errors.CheckViolation),
        ("UPDATE agent_office.space SET limit_minor=-1", (), psycopg.errors.CheckViolation),
        (
            "UPDATE agent_office.space SET limit_minor=2147483648",
            (),
            psycopg.errors.NumericValueOutOfRange,
        ),
        ("UPDATE agent_office.space SET display_name='   '", (), psycopg.errors.CheckViolation),
        (
            "UPDATE agent_office.space_membership SET status='unknown'",
            (),
            psycopg.errors.CheckViolation,
        ),
        (
            "UPDATE agent_office.space_membership SET role='admin'",
            (),
            psycopg.errors.CheckViolation,
        ),
        (
            "INSERT INTO agent_office.space_membership VALUES (%s, %s, 'active', 'owner')",
            ("55555555-5555-4555-8555-555555555555", SPACE_A.value),
            psycopg.errors.ForeignKeyViolation,
        ),
        (
            "INSERT INTO agent_office.subject_binding VALUES (%s, %s, %s, true)",
            (ISSUER_A, SUBJECT, ALICE.value),
            psycopg.errors.UniqueViolation,
        ),
        (
            "INSERT INTO agent_office.subject_binding VALUES (%s, 'subject', %s, true)",
            ("http://issuer.example.test", ALICE.value),
            psycopg.errors.CheckViolation,
        ),
        (
            "INSERT INTO agent_office.subject_binding VALUES (%s, 'bad subject', %s, true)",
            (ISSUER_A, ALICE.value),
            psycopg.errors.CheckViolation,
        ),
    ],
)
def test_schema_rejects_invalid_rows(
    db: tuple[psycopg.Connection, PostgresSpaceReadRepository],
    statement: LiteralString,
    args: tuple[object, ...],
    error: type[psycopg.Error],
) -> None:
    admin, _ = db
    with pytest.raises(error):
        admin.execute(statement, args)


def test_read_role_cannot_write_and_operational_failure_sanitized(
    db: tuple[psycopg.Connection, PostgresSpaceReadRepository],
) -> None:
    admin, repo = db
    with psycopg.connect(repo.conninfo, autocommit=True) as reader:
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            reader.execute("UPDATE agent_office.space SET limit_minor=1")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            reader.execute("CREATE TABLE agent_office.unexpected (id integer)")
    admin.execute("REVOKE SELECT ON agent_office.space FROM ao_test_reader")
    with pytest.raises(PersistenceUnavailable, match="^Persistence unavailable$") as error:
        repo.find_access_snapshot(ALICE, SPACE_A)
    assert error.value.__context__ is None
    assert "ao_test_reader" not in repr(repo)


def _space_source(tmp_path: Path) -> tuple[dict[str, str], rsa.RSAPrivateKey]:
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public = tmp_path / "issuer.pem"
    public.write_bytes(
        key.public_key().public_bytes(
            serialization.Encoding.PEM,
            serialization.PublicFormat.SubjectPublicKeyInfo,
        )
    )
    return {
        "AGENT_OFFICE_AUTH_ISSUER": ISSUER_A,
        "AGENT_OFFICE_AUTH_AUDIENCE": "agent-office-api",
        "AGENT_OFFICE_AUTH_CLIENT_ID": "synthetic-client",
        "AGENT_OFFICE_AUTH_KEY_ID": "synthetic-key",
        "AGENT_OFFICE_AUTH_PUBLIC_KEY_FILE": str(public),
        "AGENT_OFFICE_DB_HOST": "127.0.0.1",
        "AGENT_OFFICE_DB_PORT": os.environ["AO_PG_TEST_PORT"],
        "AGENT_OFFICE_DB_NAME": "ao_disposable",
        "AGENT_OFFICE_DB_READER": "ao_test_reader",
        "AGENT_OFFICE_DB_PASSWORD": os.environ["AO_PG_READER_SECRET"],
        "AGENT_OFFICE_DB_CA_FILE": os.environ["AO_PG_CA_FILE"],
    }, key


def _jwt(key: rsa.RSAPrivateKey, **overrides: object) -> str:
    now = int(time.time())
    return jwt.encode(
        {
            "iss": ISSUER_A,
            "aud": "agent-office-api",
            "client_id": "synthetic-client",
            "sub": SUBJECT,
            "jti": "synthetic-id",
            "iat": now - 10,
            "nbf": now - 5,
            "exp": now + 90,
            **overrides,
        },
        key,
        algorithm="RS256",
        headers={"typ": "at+jwt", "kid": "synthetic-key"},
    )


def test_real_uvicorn_tls_space_flow(
    db: tuple[psycopg.Connection, PostgresSpaceReadRepository],
    tmp_path: Path,
) -> None:
    admin, _ = db
    source, key = _space_source(tmp_path)
    token = _jwt(key, actor_id=BOB.as_text(), role="owner")
    headers = {"Authorization": f"Bearer {token}", "X-Actor-Id": BOB.as_text()}
    # Transfer an already-owned loopback socket, avoiding a release/rebind race.
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        process = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                "app.main:create_app",
                "--factory",
                "--fd",
                str(sock.fileno()),
                "--no-access-log",
                "--no-proxy-headers",
            ],
            pass_fds=(sock.fileno(),),
            env={**os.environ, **source},
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
        )
    path = "/api/v1/spaces/" + SPACE_A.as_text()
    try:
        with httpx.Client(
            base_url=f"http://127.0.0.1:{port}", timeout=10, trust_env=False
        ) as client:
            for _ in range(100):
                if process.poll() is not None:
                    pytest.fail("Protected HTTP integration server exited during startup")
                try:
                    assert client.get("/health").json() == {"status": "ok"}
                    break
                except httpx.ConnectError:
                    time.sleep(0.05)
            else:
                pytest.fail("Protected HTTP integration server did not start")
            valid = client.get(path, headers=headers)
            assert valid.status_code == 200
            assert valid.headers["cache-control"] == "no-store"
            assert valid.json() == {
                "id": SPACE_A.as_text(),
                "displayName": "Space A",
                "budget": {"currency": "BRL", "limitMinor": 0},
            }
            denied = client.get("/api/v1/spaces/" + SPACE_B.as_text(), headers=headers)
            unknown = client.get(
                "/api/v1/spaces/55555555-5555-4555-8555-555555555555", headers=headers
            )
            malformed = client.get("/api/v1/spaces/not-a-space", headers=headers)
            assert denied.status_code == unknown.status_code == malformed.status_code == 404
            assert denied.json() == unknown.json() == malformed.json()
            for response in (denied, unknown, malformed):
                assert response.headers["cache-control"] == "no-store"
            wrong = _jwt(rsa.generate_private_key(public_exponent=65537, key_size=2048))
            for bad in (
                [("Authorization", f"Bearer {wrong}")],
                [("Authorization", f"Bearer {token}"), ("Authorization", f"Bearer {token}")],
                [],
            ):
                unauth = client.get(path, headers=bad)
                assert unauth.status_code == 401
                assert unauth.headers["www-authenticate"] == "Bearer"
            # A genuine signature with expired claims wins over malformed path/query/body.
            now = int(time.time())
            expired = _jwt(key, iat=now - 120, nbf=now - 110, exp=now - 1)
            invalid = client.request(
                "GET",
                "/api/v1/spaces/malformed-opaque-id?actor=synthetic",
                headers={"Authorization": f"Bearer {expired}"},
                content=b"synthetic",
            )
            assert invalid.status_code == 401
            assert invalid.headers["cache-control"] == "no-store"
            assert invalid.headers["www-authenticate"] == "Bearer"
            assert invalid.headers["content-type"] == "application/problem+json"
            assert invalid.json() == {
                "type": "about:blank",
                "title": "Authentication required",
                "status": 401,
                "code": "AUTHENTICATION_REQUIRED",
            }
            for marker in (expired, "malformed-opaque-id", "actor=synthetic"):
                assert marker not in invalid.text
            assert client.get(path + "?actor=synthetic", headers=headers).status_code == 400
            assert (
                client.request("GET", path, headers=headers, content=b"synthetic").status_code
                == 400
            )
            admin.execute(
                "UPDATE agent_office.space_membership SET status='revoked' "
                "WHERE principal_id=%s AND space_id=%s",
                (ALICE.value, SPACE_A.value),
            )
            assert client.get(path, headers=headers).status_code == 404
            admin.execute(
                "UPDATE agent_office.subject_binding SET active=false "
                "WHERE issuer=%s AND subject=%s",
                (ISSUER_A, SUBJECT),
            )
            assert client.get(path, headers=headers).status_code == 401
            admin.execute("REVOKE SELECT ON agent_office.subject_binding FROM ao_test_reader")
            assert client.get(path, headers=headers).status_code == 503
            assert client.get("/health").json() == {"status": "ok"}
    finally:
        if process.poll() is None:
            process.terminate()
        try:
            logs, _ = process.communicate(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            logs, _ = process.communicate(timeout=5)
            pytest.fail("Owned integration server did not shut down gracefully")
    for value in (token, expired, path, SUBJECT, source["AGENT_OFFICE_DB_PASSWORD"]):
        assert value.encode() not in logs


@pytest.mark.anyio
@pytest.mark.parametrize("case", ["wrong-ca", "wrong-host"])
async def test_tls_validation_failure_is_generic(
    db: tuple[psycopg.Connection, PostgresSpaceReadRepository],
    tmp_path: Path,
    case: str,
) -> None:
    source, key = _space_source(tmp_path)
    if case == "wrong-ca":
        folder = tmp_path / "other"
        folder.mkdir()
        source["AGENT_OFFICE_DB_CA_FILE"] = str(generate_tls(folder))
    else:
        # Same loopback address, but fixture certificate has IP SAN only.
        source["AGENT_OFFICE_DB_HOST"] = "localhost"
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=create_app(Settings(), source=source)),
        base_url="http://testserver",
    ) as client:
        response = await client.get(
            "/api/v1/spaces/" + SPACE_A.as_text(),
            headers={"Authorization": f"Bearer {_jwt(key)}"},
        )
    assert response.status_code == 503
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {
        "type": "about:blank",
        "title": "Service unavailable",
        "status": 503,
        "code": "SERVICE_UNAVAILABLE",
    }


@pytest.mark.browser
def test_real_browser_space_flow(
    db: tuple[psycopg.Connection, PostgresSpaceReadRepository],
    tmp_path: Path,
) -> None:
    """Real browser, app factory, Uvicorn and TLS DB; no production identity provider."""
    admin, _ = db
    admin.execute("UPDATE agent_office.space SET limit_minor=15000 WHERE id=%s", (SPACE_A.value,))
    admin.execute("UPDATE agent_office.space SET limit_minor=27550 WHERE id=%s", (SPACE_B.value,))
    admin.execute(
        "INSERT INTO agent_office.subject_binding VALUES "
        "(%s, 'subject-b', %s, true), (%s, 'inactive-subject', %s, false)",
        (ISSUER_A, BOB.value, ISSUER_A, ALICE.value),
    )
    source, key = _space_source(tmp_path)
    source["AGENT_OFFICE_ALLOWED_ORIGINS"] = "http://127.0.0.1:4174"
    source["AGENT_OFFICE_EXPOSE_DOCS"] = "false"
    now = int(time.time())
    tokens = {
        "alice": _jwt(key, exp=now + 600),
        "rotated": _jwt(key, exp=now + 600, jti="synthetic-rotation"),
        "bob": _jwt(key, sub="subject-b", exp=now + 600),
        "inactive": _jwt(key, sub="inactive-subject", exp=now + 600),
        "expired": _jwt(key, iat=now - 120, nbf=now - 110, exp=now - 1),
    }
    private = tmp_path / "browser-private"
    private.mkdir(mode=0o700)
    fixture = private / "fixture.json"
    frontend = Path(__file__).resolve().parents[3] / "frontend"
    # Explicit minimal child environments. DB configuration never enters the browser process.
    base_env = {
        "PATH": os.environ["PATH"],
        "HOME": str(private),
        "LANG": "C.UTF-8",
        "CI": "1",
        "PYTHONNOUSERSITE": "1",
        "PYTHONUTF8": "1",
    }
    process: subprocess.Popen[bytes] | None = None
    try:
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
            api = f"http://127.0.0.1:{port}"
            fd = os.open(fixture, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                json.dump({"api": api, "tokens": tokens}, handle)
            process = subprocess.Popen(
                [
                    sys.executable,
                    "-m",
                    "uvicorn",
                    "app.main:create_app",
                    "--factory",
                    "--fd",
                    str(sock.fileno()),
                    "--no-access-log",
                    "--no-proxy-headers",
                ],
                pass_fds=(sock.fileno(),),
                env={**base_env, **source},
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
            )
        with httpx.Client(base_url=api, timeout=1, trust_env=False) as client:
            for _ in range(100):
                if process.poll() is not None:
                    pytest.fail("Browser API exited during startup")
                try:
                    if client.get("/health").json() == {"status": "ok"}:
                        break
                except httpx.HTTPError:
                    time.sleep(0.05)
            else:
                pytest.fail("Browser API startup timed out")
            path = "/api/v1/spaces/" + SPACE_A.as_text()
            preflight = {
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "authorization",
            }
            allowed = client.options(path, headers={**preflight, "Origin": "http://127.0.0.1:4174"})
            assert allowed.status_code == 200
            assert allowed.headers["access-control-allow-origin"] == "http://127.0.0.1:4174"
            assert "authorization" in allowed.headers["access-control-allow-headers"].lower()
            assert allowed.headers.get("access-control-allow-credentials") is None
            blocked = client.options(path, headers={**preflight, "Origin": "http://127.0.0.1:4175"})
            assert blocked.status_code == 400
            assert blocked.headers.get("access-control-allow-origin") is None
        browser_env = {
            **base_env,
            "AO_BROWSER_FIXTURE": str(fixture),
            "PLAYWRIGHT_BROWSERS_PATH": os.environ["PLAYWRIGHT_BROWSERS_PATH"],
        }
        # Direct root-workspace locked Playwright runner, with no credential-bearing argv.
        browser = subprocess.Popen(
            [
                "node",
                "../node_modules/@playwright/test/cli.js",
                "test",
                "--config",
                "e2e-integration/space.config.ts",
            ],
            cwd=frontend,
            env=browser_env,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )
        try:
            output, _ = browser.communicate(timeout=150)
        except subprocess.TimeoutExpired:
            # Signal only the session created for this specific runner and its children.
            if browser.poll() is None:
                browser.terminate()
            try:
                browser.communicate(timeout=5)
            except subprocess.TimeoutExpired:
                os.killpg(browser.pid, signal.SIGKILL)
                browser.communicate(timeout=5)
            pytest.fail("Owned browser runner timed out", pytrace=False)
        protected = (*tokens.values(), source["AGENT_OFFICE_DB_PASSWORD"])
        if any(value.encode() in output for value in protected):
            pytest.fail("Browser runner output contained protected fixture data", pytrace=False)
        print(output.decode(errors="replace"))
        assert browser.returncode == 0, "Real browser Space assertions failed"
    finally:
        try:
            if process is not None:
                if process.poll() is None:
                    process.terminate()
                try:
                    logs, _ = process.communicate(timeout=10)
                except subprocess.TimeoutExpired:
                    process.kill()
                    logs, _ = process.communicate(timeout=5)
                    pytest.fail("Owned browser API did not shut down gracefully", pytrace=False)
                if any(
                    value.encode() in logs
                    for value in (*tokens.values(), source["AGENT_OFFICE_DB_PASSWORD"])
                ):
                    pytest.fail("API log contained protected fixture data", pytrace=False)
        finally:
            fixture.unlink(missing_ok=True)
            if (private / "results").is_dir():
                shutil.rmtree(private / "results")


@contextmanager
def run_schema(admin: psycopg.Connection) -> Generator[bool]:
    """Use a distinct, non-superuser, non-login migration owner."""
    up = _MIGRATIONS / "0002_run_state.up.sql"
    if not up.is_file():
        yield False  # RED: existing DB really lacks the feature.
        return
    admin.execute("CREATE ROLE ao_test_migrator NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE")
    admin.execute("GRANT USAGE, CREATE ON SCHEMA agent_office TO ao_test_migrator")
    admin.execute(
        "GRANT SELECT, UPDATE, REFERENCES ON agent_office.space_membership TO ao_test_migrator"
    )
    try:
        admin.execute("SET ROLE ao_test_migrator")
        try:
            admin.execute(cast(LiteralString, up.read_text()))
        finally:
            admin.execute("RESET ROLE")
        try:
            yield True
        finally:
            admin.execute("SET ROLE ao_test_migrator")
            try:
                admin.execute(
                    cast(LiteralString, (_MIGRATIONS / "0002_run_state.down.sql").read_text())
                )
            finally:
                admin.execute("RESET ROLE")
    finally:
        admin.execute("REVOKE ALL ON agent_office.space_membership FROM ao_test_migrator")
        admin.execute("REVOKE ALL ON SCHEMA agent_office FROM ao_test_migrator")
        admin.execute("DROP ROLE ao_test_migrator")


def test_run_storage_migration_exposes_durable_scoped_state(
    db: tuple[psycopg.Connection, PostgresSpaceReadRepository],
) -> None:
    """Observe actual DB capabilities after the available migrations, not import/setup failure."""
    admin, _ = db
    for _ in range(2):
        with run_schema(admin):
            result = admin.execute(
                "SELECT to_regclass('agent_office.run') IS NOT NULL, "
                "to_regclass('agent_office.run_receipt') IS NOT NULL, "
                "to_regclass('agent_office.run_grant') IS NOT NULL, "
                "to_regprocedure('agent_office.lock_run_grant(uuid,uuid,text)') IS NOT NULL"
            ).fetchone()
            assert result == (True, True, True, True), "Durable scoped run storage is absent"
        assert admin.execute("SELECT to_regclass('agent_office.run') IS NULL").fetchone() == (True,)


RUN_A = RunId.parse("66666666-6666-4666-8666-666666666666")
RUN_B = RunId.parse("77777777-7777-4777-8777-777777777777")
WORKER = WorkerId.parse("88888888-8888-4888-8888-888888888888")
WORKER_B = WorkerId.parse("99999999-9999-4999-8999-999999999999")
SCOPE_A = RunScope(ALICE, SPACE_A, RUN_A)
SCOPE_B = RunScope(BOB, SPACE_B, RUN_A)
RESEARCH = Evidence(Task.RESEARCH, EvidenceKind.RESEARCH_FIXTURE)
ANALYSIS = Evidence(Task.ANALYSIS, EvidenceKind.ANALYSIS_FIXTURE)


def db_tick(admin: psycopg.Connection) -> int:
    row = admin.execute("SELECT floor(extract(epoch FROM clock_timestamp()))::bigint").fetchone()
    assert row is not None
    return row[0]


@pytest.fixture
def run_db(
    db: tuple[psycopg.Connection, PostgresSpaceReadRepository],
) -> Iterator[tuple[psycopg.Connection, str]]:
    admin, reader = db
    writer_secret = secrets.token_urlsafe(32)
    admin.execute(
        sql.SQL(
            "CREATE ROLE ao_test_writer LOGIN PASSWORD {} NOSUPERUSER NOCREATEDB NOCREATEROLE"
        ).format(sql.Literal(writer_secret))
    )
    try:
        with run_schema(admin) as applied:
            if applied:
                admin.execute("GRANT USAGE ON SCHEMA agent_office TO ao_test_writer")
                admin.execute("GRANT SELECT, INSERT, UPDATE ON agent_office.run TO ao_test_writer")
                admin.execute("GRANT SELECT, INSERT ON agent_office.run_receipt TO ao_test_writer")
                admin.execute(
                    "GRANT EXECUTE ON FUNCTION agent_office.lock_run_grant(uuid,uuid,text) "
                    "TO ao_test_writer"
                )
                admin.execute(
                    "INSERT INTO agent_office.run_grant VALUES "
                    "(%s,%s,true,true,true,true,true), (%s,%s,true,true,true,true,true)",
                    (ALICE.value, SPACE_A.value, BOB.value, SPACE_B.value),
                )
            yield (
                admin,
                make_conninfo(reader.conninfo, user="ao_test_writer", password=writer_secret),
            )
    finally:
        admin.execute("REVOKE USAGE ON SCHEMA agent_office FROM ao_test_writer")
        admin.execute("DROP ROLE ao_test_writer")


def test_run_durable_create_read_reopen_receipt(
    run_db: tuple[psycopg.Connection, str],
) -> None:
    admin, conn = run_db
    deadline = db_tick(admin) + 60
    service = DurableRunService(PostgresRunUnitOfWork(conn))
    queued = service.create(SCOPE_A, "create-once", Workflow.TWO_SPECIALISTS, deadline)
    assert queued.status is RunStatus.QUEUED
    reopened = DurableRunService(PostgresRunUnitOfWork(conn))
    assert reopened.read(SCOPE_A) == queued
    claimed = reopened.claim(SCOPE_A, WORKER, 0, 30)
    assert claimed.revision == claimed.fence == 1
    assert reopened.create(SCOPE_A, "create-once", Workflow.TWO_SPECIALISTS, deadline) == queued
    first = reopened.advance(SCOPE_A, WORKER, 1, 1, RESEARCH)
    assert first.evidence == (RESEARCH,)
    final = reopened.advance(SCOPE_A, WORKER, 1, 2, ANALYSIS)
    assert final.status is RunStatus.COMPLETED
    assert DurableRunService(PostgresRunUnitOfWork(conn)).read(SCOPE_A) == final
    with pytest.raises(RunConflict, match="^Run conflict$"):
        reopened.create(SCOPE_A, "create-once", Workflow.TWO_SPECIALISTS, deadline + 1)


def test_run_durable_absent_grant_denies_before_mutation(
    run_db: tuple[psycopg.Connection, str],
) -> None:
    admin, conn = run_db
    denied = RunScope(ALICE, SPACE_B, RUN_B)
    service = DurableRunService(PostgresRunUnitOfWork(conn))
    with pytest.raises(RunUnavailable, match="^Run unavailable$"):
        service.create(denied, "denied-create", Workflow.TWO_SPECIALISTS, db_tick(admin) + 60)
    assert admin.execute("SELECT count(*) FROM agent_office.run").fetchone() == (0,)
    assert admin.execute("SELECT count(*) FROM agent_office.run_receipt").fetchone() == (0,)


def test_run_scope_grant_revoke_read_and_namespace(run_db: tuple[psycopg.Connection, str]) -> None:
    admin, conn = run_db
    service = DurableRunService(PostgresRunUnitOfWork(conn))
    deadline = db_tick(admin) + 60
    a = service.create(SCOPE_A, "same", Workflow.TWO_SPECIALISTS, deadline)
    b = service.create(SCOPE_B, "same", Workflow.TWO_SPECIALISTS, deadline)
    assert a.scope != b.scope
    with pytest.raises(RunConflict):
        service.create(RunScope(ALICE, SPACE_A, RUN_B), "same", Workflow.TWO_SPECIALISTS, deadline)
    with pytest.raises(RunUnavailable):
        service.read(RunScope(BOB, SPACE_A, RUN_A))
    admin.execute(
        "UPDATE agent_office.run_grant SET allow_read=false WHERE principal_id=%s", (ALICE.value,)
    )
    for command in (
        lambda: service.read(SCOPE_A),
        lambda: service.create(SCOPE_A, "same", Workflow.TWO_SPECIALISTS, deadline),
        lambda: service.claim(SCOPE_A, WORKER, 0, 30),
    ):
        with pytest.raises(RunUnavailable):
            command()
    admin.execute(
        "UPDATE agent_office.run_grant SET allow_read=true, allow_claim=false "
        "WHERE principal_id=%s",
        (ALICE.value,),
    )
    assert service.read(SCOPE_A) == a
    with pytest.raises(RunUnavailable):
        service.claim(SCOPE_A, WORKER, 0, 30)
    admin.execute(
        "UPDATE agent_office.space_membership SET status='revoked' "
        "WHERE principal_id=%s AND space_id=%s",
        (ALICE.value, SPACE_A.value),
    )
    with pytest.raises(RunUnavailable):
        service.read(SCOPE_A)
    assert service.read(SCOPE_B) == b


def test_run_concurrent_duplicate_and_cancel_claim_race(
    run_db: tuple[psycopg.Connection, str],
) -> None:
    admin, conn = run_db
    deadline = db_tick(admin) + 60
    service = DurableRunService(PostgresRunUnitOfWork(conn))
    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(service.create, SCOPE_A, "dupe", Workflow.TWO_SPECIALISTS, deadline)
        second = pool.submit(service.create, SCOPE_A, "dupe", Workflow.TWO_SPECIALISTS, deadline)
        queued = first.result(timeout=10)
        assert second.result(timeout=10) == queued
    assert admin.execute("SELECT count(*) FROM agent_office.run").fetchone() == (1,)
    assert admin.execute("SELECT count(*) FROM agent_office.run_receipt").fetchone() == (1,)
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [
            pool.submit(service.claim, SCOPE_A, WORKER, 0, 30),
            pool.submit(service.cancel, SCOPE_A, "cancel-race", 0),
        ]
        outcomes = []
        for f in futures:
            try:
                outcomes.append(f.result(timeout=10))
            except RunConflict:
                pass
    assert len(outcomes) == 1
    assert service.read(SCOPE_A) == outcomes[0]


def test_run_reclaim_stale_fence_cancel_receipt(run_db: tuple[psycopg.Connection, str]) -> None:
    admin, conn = run_db
    service = DurableRunService(PostgresRunUnitOfWork(conn))
    service.create(SCOPE_A, "create", Workflow.TWO_SPECIALISTS, db_tick(admin) + 60)
    claimed = service.claim(SCOPE_A, WORKER, 0, 1)
    assert claimed.lease is not None
    deadline = time.monotonic() + 3
    while db_tick(admin) < claimed.lease.expires_at and time.monotonic() < deadline:
        time.sleep(0.02)
    second = service.claim(SCOPE_A, WORKER_B, 1, 30)
    assert second.fence == 2
    with pytest.raises(RunConflict):
        service.advance(SCOPE_A, WORKER, 1, 2, RESEARCH)
    canceled = service.cancel(SCOPE_A, "cancel", 2)
    assert canceled.status is RunStatus.CANCELED
    assert service.cancel(SCOPE_A, "cancel", 2) == canceled
    with pytest.raises(RunConflict):
        service.advance(SCOPE_A, WORKER_B, 2, 3, RESEARCH)


def test_run_writer_cannot_change_authority_or_receipts(
    run_db: tuple[psycopg.Connection, str],
) -> None:
    admin, conn = run_db
    service = DurableRunService(PostgresRunUnitOfWork(conn))
    service.create(SCOPE_A, "create", Workflow.TWO_SPECIALISTS, db_tick(admin) + 60)
    with psycopg.connect(conn, autocommit=True) as writer:
        for statement in (
            "UPDATE agent_office.run_grant SET allow_cancel=true",
            "UPDATE agent_office.space_membership SET status='active'",
            "UPDATE agent_office.run_receipt SET revision=0",
            "DELETE FROM agent_office.run_receipt",
            "DELETE FROM agent_office.run",
            "CREATE TABLE agent_office.unexpected_run_table (id integer)",
        ):
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                writer.execute(cast(LiteralString, statement))
    assert admin.execute(
        "SELECT NOT p.prosecdef OR r.rolsuper FROM pg_proc p JOIN pg_roles r ON p.proowner=r.oid "
        "WHERE p.oid='agent_office.lock_run_grant(uuid,uuid,text)'::regprocedure"
    ).fetchone() == (False,)
    assert admin.execute(
        "SELECT proconfig=ARRAY['search_path=pg_catalog'], NOT EXISTS "
        "(SELECT 1 FROM aclexplode(coalesce(proacl, acldefault('f',proowner))) "
        "WHERE grantee=0 AND privilege_type='EXECUTE') "
        "FROM pg_proc WHERE oid='agent_office.lock_run_grant(uuid,uuid,text)'::regprocedure"
    ).fetchone() == (True, True)
    admin.execute("SET ROLE ao_test_reader")
    try:
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            admin.execute(
                "SELECT agent_office.lock_run_grant(%s,%s,'read')", (ALICE.value, SPACE_A.value)
            )
    finally:
        admin.execute("RESET ROLE")


def test_run_receipt_insert_failure_rolls_back_row(run_db: tuple[psycopg.Connection, str]) -> None:
    admin, conn = run_db
    service = DurableRunService(PostgresRunUnitOfWork(conn))
    admin.execute("REVOKE INSERT ON agent_office.run_receipt FROM ao_test_writer")
    with pytest.raises(RunOperationFailed, match="^Run operation failed$"):
        service.create(SCOPE_A, "rollback", Workflow.TWO_SPECIALISTS, db_tick(admin) + 60)
    assert admin.execute("SELECT count(*) FROM agent_office.run").fetchone() == (0,)
    assert admin.execute("SELECT count(*) FROM agent_office.run_receipt").fetchone() == (0,)


def wait_for_run_lock(admin: psycopg.Connection, app_name: str = "ao_run_uow") -> None:
    deadline = time.monotonic() + 2
    while time.monotonic() < deadline:
        admin.execute("SELECT pg_stat_clear_snapshot()")
        found = admin.execute(
            "SELECT EXISTS (SELECT 1 FROM pg_stat_activity "
            "WHERE application_name=%s AND wait_event_type='Lock')",
            (app_name,),
        ).fetchone()
        if found == (True,):
            return
        time.sleep(0.02)
    pytest.fail("Expected actual PostgreSQL command lock wait was not observed")


def test_run_clock_sample_after_wait_rejects_expired_lease(
    run_db: tuple[psycopg.Connection, str],
) -> None:
    admin, conn = run_db
    service = DurableRunService(PostgresRunUnitOfWork(conn))
    service.create(SCOPE_A, "create", Workflow.TWO_SPECIALISTS, db_tick(admin) + 60)
    claimed = service.claim(SCOPE_A, WORKER, 0, 2)
    assert claimed.lease is not None
    with ThreadPoolExecutor(max_workers=1) as pool:
        with admin.transaction():
            admin.execute("SELECT 1 FROM agent_office.run FOR UPDATE")
            future = pool.submit(service.advance, SCOPE_A, WORKER, 1, 1, RESEARCH)
            wait_for_run_lock(admin)
            deadline = time.monotonic() + 3
            while db_tick(admin) < claimed.lease.expires_at and time.monotonic() < deadline:
                time.sleep(0.02)
        with pytest.raises(RunConflict):
            future.result(timeout=7)
    assert service.read(SCOPE_A) == claimed


def test_run_grant_revoke_while_command_waits(run_db: tuple[psycopg.Connection, str]) -> None:
    admin, conn = run_db
    service = DurableRunService(PostgresRunUnitOfWork(conn))
    deadline = db_tick(admin) + 60
    with ThreadPoolExecutor(max_workers=1) as pool:
        with admin.transaction():
            admin.execute(
                "UPDATE agent_office.run_grant SET allow_create=false WHERE principal_id=%s",
                (ALICE.value,),
            )
            future = pool.submit(
                service.create, SCOPE_A, "revoked-during-wait", Workflow.TWO_SPECIALISTS, deadline
            )
            wait_for_run_lock(admin)
        with pytest.raises(RunUnavailable):
            future.result(timeout=7)
    assert admin.execute("SELECT count(*) FROM agent_office.run").fetchone() == (0,)
    assert admin.execute("SELECT count(*) FROM agent_office.run_receipt").fetchone() == (0,)


def test_run_state_and_receipt_malformed_rejected(run_db: tuple[psycopg.Connection, str]) -> None:
    admin, conn = run_db
    service = DurableRunService(PostgresRunUnitOfWork(conn))
    deadline = db_tick(admin) + 60
    queued = service.create(SCOPE_A, "create", Workflow.TWO_SPECIALISTS, deadline)
    with pytest.raises(psycopg.errors.CheckViolation):
        admin.execute("UPDATE agent_office.run SET revision=50")
    assert service.read(SCOPE_A) == queued
    canceled = service.cancel(SCOPE_A, "cancel", 0)
    with pytest.raises(psycopg.errors.CheckViolation):
        admin.execute("UPDATE agent_office.run_receipt SET revision=50 WHERE operation='cancel'")
    admin.execute(
        "UPDATE agent_office.run_receipt SET deadline=deadline+1 WHERE operation='cancel'"
    )
    with pytest.raises(RunOperationFailed, match="^Run operation failed$"):
        service.cancel(SCOPE_A, "cancel", 0)
    assert service.read(SCOPE_A) == canceled


def test_run_advance_cancel_race_and_cancel_receipt_rollback(
    run_db: tuple[psycopg.Connection, str],
) -> None:
    admin, conn = run_db
    service = DurableRunService(PostgresRunUnitOfWork(conn))
    service.create(SCOPE_A, "create", Workflow.TWO_SPECIALISTS, db_tick(admin) + 60)
    claimed = service.claim(SCOPE_A, WORKER, 0, 30)
    admin.execute("REVOKE INSERT ON agent_office.run_receipt FROM ao_test_writer")
    with pytest.raises(RunOperationFailed):
        service.cancel(SCOPE_A, "rollback-cancel", claimed.revision)
    assert service.read(SCOPE_A) == claimed
    assert admin.execute("SELECT count(*) FROM agent_office.run_receipt").fetchone() == (1,)
    admin.execute("GRANT INSERT ON agent_office.run_receipt TO ao_test_writer")
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [
            pool.submit(service.advance, SCOPE_A, WORKER, 1, 1, RESEARCH),
            pool.submit(service.cancel, SCOPE_A, "cancel-advance", 1),
        ]
        outcomes = []
        for f in futures:
            try:
                outcomes.append(f.result(timeout=10))
            except RunConflict:
                pass
    assert len(outcomes) == 1
    assert service.read(SCOPE_A) == outcomes[0]
    if outcomes[0].status is RunStatus.CANCELED:
        assert service.cancel(SCOPE_A, "cancel-advance", 1) == outcomes[0]


def test_run_no_explicit_grant_and_db_time_rollback_fail_closed(
    run_db: tuple[psycopg.Connection, str],
) -> None:
    admin, conn = run_db
    service = DurableRunService(PostgresRunUnitOfWork(conn))
    deadline = db_tick(admin) + 60
    queued = service.create(SCOPE_A, "create", Workflow.TWO_SPECIALISTS, deadline)
    admin.execute("DELETE FROM agent_office.run_grant WHERE principal_id=%s", (ALICE.value,))
    with pytest.raises(RunUnavailable):
        service.read(SCOPE_A)
    with pytest.raises(RunUnavailable):
        service.create(SCOPE_A, "create", Workflow.TWO_SPECIALISTS, deadline)
    admin.execute(
        "INSERT INTO agent_office.run_grant VALUES (%s,%s,true,true,true,true,true)",
        (ALICE.value, SPACE_A.value),
    )
    # Simulate a prior durable mutation tick later than the DB clock, without modifying system time.
    admin.execute("UPDATE agent_office.run SET last_tick=%s", (db_tick(admin) + 30,))
    with pytest.raises(RunOperationFailed):
        service.claim(SCOPE_A, WORKER, 0, 30)
    assert service.read(SCOPE_A) == queued


def test_run_writer_tls_wrong_host_and_ambient_rejected(
    run_db: tuple[psycopg.Connection, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    admin, conn = run_db
    deadline = db_tick(admin) + 60
    wrong = DurableRunService(PostgresRunUnitOfWork(make_conninfo(conn, host="localhost")))
    with pytest.raises(RunOperationFailed, match="^Run operation failed$"):
        wrong.create(SCOPE_A, "wrong-host", Workflow.TWO_SPECIALISTS, deadline)
    monkeypatch.setenv("PGHOSTADDR", "127.0.0.1")
    with pytest.raises(RunOperationFailed):
        DurableRunService(PostgresRunUnitOfWork(conn)).read(SCOPE_A)
    assert admin.execute("SELECT count(*) FROM agent_office.run").fetchone() == (0,)


@pytest.mark.parametrize("divergent", [False, True])
def test_run_actual_duplicate_overlap(
    run_db: tuple[psycopg.Connection, str], divergent: bool
) -> None:
    admin, conn = run_db
    deadline = db_tick(admin) + 60
    uow = PostgresRunUnitOfWork(conn)
    service = DurableRunService(uow)
    other_scope = RunScope(ALICE, SPACE_A, RUN_B) if divergent else SCOPE_A
    with ThreadPoolExecutor(max_workers=1) as pool:
        with uow.transaction(SCOPE_A, RunPermission.CREATE) as tx:
            winner = RunService(tx, tx, tx).create(
                SCOPE_A, "overlap", Workflow.TWO_SPECIALISTS, deadline
            )
            future = pool.submit(
                service.create, other_scope, "overlap", Workflow.TWO_SPECIALISTS, deadline
            )
            wait_for_run_lock(admin)
            assert not future.done()
        if divergent:
            with pytest.raises(RunConflict):
                future.result(timeout=7)
            with pytest.raises(RunUnavailable):
                service.read(other_scope)
        else:
            assert future.result(timeout=7) == winner
    assert admin.execute("SELECT count(*) FROM agent_office.run").fetchone() == (1,)
    assert admin.execute("SELECT count(*) FROM agent_office.run_receipt").fetchone() == (1,)


@pytest.mark.parametrize("race", ["claim-claim", "claim-cancel", "advance-cancel"])
def test_run_actual_mutation_overlap(run_db: tuple[psycopg.Connection, str], race: str) -> None:
    admin, conn = run_db
    uow = PostgresRunUnitOfWork(conn)
    service = DurableRunService(uow)
    service.create(SCOPE_A, "create", Workflow.TWO_SPECIALISTS, db_tick(admin) + 60)
    if race == "advance-cancel":
        service.claim(SCOPE_A, WORKER, 0, 30)
    operation = RunPermission.ADVANCE if race == "advance-cancel" else RunPermission.CLAIM
    with ThreadPoolExecutor(max_workers=1) as pool:
        with uow.transaction(SCOPE_A, operation) as tx:
            bound = RunService(tx, tx, tx)
            if race == "advance-cancel":
                winner = bound.advance(SCOPE_A, WORKER, 1, 1, RESEARCH)
                future = pool.submit(service.cancel, SCOPE_A, "late-cancel", 1)
            elif race == "claim-cancel":
                winner = bound.claim(SCOPE_A, WORKER, 0, 30)
                future = pool.submit(service.cancel, SCOPE_A, "late-cancel", 0)
            else:
                winner = bound.claim(SCOPE_A, WORKER, 0, 30)
                future = pool.submit(service.claim, SCOPE_A, WORKER_B, 0, 30)
            wait_for_run_lock(admin)
            assert not future.done()
        with pytest.raises(RunConflict):
            future.result(timeout=7)
    assert service.read(SCOPE_A) == winner
    assert admin.execute("SELECT count(*) FROM agent_office.run_receipt").fetchone() == (1,)


def test_run_reclaim_after_committed_research_preserves_prefix(
    run_db: tuple[psycopg.Connection, str],
) -> None:
    admin, conn = run_db
    service = DurableRunService(PostgresRunUnitOfWork(conn))
    service.create(SCOPE_A, "create", Workflow.TWO_SPECIALISTS, db_tick(admin) + 60)
    claimed = service.claim(SCOPE_A, WORKER, 0, 4)
    assert claimed.lease is not None
    first = service.advance(SCOPE_A, WORKER, 1, 1, RESEARCH)
    assert first.evidence == (RESEARCH,)
    deadline = time.monotonic() + 5
    while db_tick(admin) < claimed.lease.expires_at and time.monotonic() < deadline:
        time.sleep(0.025)
    assert db_tick(admin) >= claimed.lease.expires_at
    reopened = DurableRunService(PostgresRunUnitOfWork(conn))
    second = reopened.claim(SCOPE_A, WORKER_B, 2, 30)
    assert second.fence == 2 and second.revision == 3
    assert second.evidence == (RESEARCH,)
    with pytest.raises(RunConflict):
        reopened.advance(SCOPE_A, WORKER, 1, 3, ANALYSIS)
    final = reopened.advance(SCOPE_A, WORKER_B, 2, 3, ANALYSIS)
    assert final.status is RunStatus.COMPLETED and final.evidence == (RESEARCH, ANALYSIS)


def test_run_command_first_revocation_waits_then_replay_denies(
    run_db: tuple[psycopg.Connection, str],
) -> None:
    admin, conn = run_db
    uow = PostgresRunUnitOfWork(conn)
    service = DurableRunService(uow)
    deadline = db_tick(admin) + 60
    revoke_conn = make_conninfo(
        conn, user="ao_test_admin", password=os.environ["AO_PG_ADMIN_SECRET"]
    )

    def revoke() -> None:
        with psycopg.connect(
            revoke_conn,
            application_name="ao_test_revoker",
            connect_timeout=3,
            options="-c lock_timeout=4500 -c statement_timeout=6000",
        ) as revoker:
            revoker.execute(
                "UPDATE agent_office.run_grant SET allow_create=false WHERE principal_id=%s",
                (ALICE.value,),
            )

    with ThreadPoolExecutor(max_workers=1) as pool:
        with uow.transaction(SCOPE_A, RunPermission.CREATE) as tx:
            winner = RunService(tx, tx, tx).create(
                SCOPE_A, "before-revoke", Workflow.TWO_SPECIALISTS, deadline
            )
            future = pool.submit(revoke)
            wait_for_run_lock(admin, "ao_test_revoker")
            assert not future.done()
        future.result(timeout=7)
    assert service.read(SCOPE_A) == winner
    with pytest.raises(RunUnavailable):
        service.create(SCOPE_A, "before-revoke", Workflow.TWO_SPECIALISTS, deadline)
    assert admin.execute("SELECT count(*) FROM agent_office.run_receipt").fetchone() == (1,)


@pytest.mark.parametrize("permission", ["create", "claim", "advance", "cancel"])
def test_run_specific_action_grant_missing_with_read(
    run_db: tuple[psycopg.Connection, str], permission: str
) -> None:
    admin, conn = run_db
    service = DurableRunService(PostgresRunUnitOfWork(conn))
    deadline = db_tick(admin) + 60
    original = None
    if permission != "create":
        original = service.create(SCOPE_A, "create", Workflow.TWO_SPECIALISTS, deadline)
    if permission == "advance":
        original = service.claim(SCOPE_A, WORKER, 0, 30)
    admin.execute(
        sql.SQL("UPDATE agent_office.run_grant SET {}=false WHERE principal_id=%s").format(
            sql.Identifier("allow_" + permission)
        ),
        (ALICE.value,),
    )
    with pytest.raises(RunUnavailable):
        if permission == "create":
            service.create(SCOPE_A, "denied", Workflow.TWO_SPECIALISTS, deadline)
        elif permission == "claim":
            service.claim(SCOPE_A, WORKER, 0, 30)
        elif permission == "advance":
            service.advance(SCOPE_A, WORKER, 1, 1, RESEARCH)
        else:
            service.cancel(SCOPE_A, "denied", 0)
    if original is None:
        with pytest.raises(RunUnavailable):
            service.read(SCOPE_A)
        assert admin.execute("SELECT count(*) FROM agent_office.run").fetchone() == (0,)
        assert admin.execute("SELECT count(*) FROM agent_office.run_receipt").fetchone() == (0,)
    else:
        assert service.read(SCOPE_A) == original
        assert admin.execute("SELECT count(*) FROM agent_office.run_receipt").fetchone() == (1,)


def test_run_revoked_cancel_receipt_cannot_be_replayed(
    run_db: tuple[psycopg.Connection, str],
) -> None:
    admin, conn = run_db
    service = DurableRunService(PostgresRunUnitOfWork(conn))
    service.create(SCOPE_A, "create", Workflow.TWO_SPECIALISTS, db_tick(admin) + 60)
    canceled = service.cancel(SCOPE_A, "cancel", 0)
    admin.execute(
        "UPDATE agent_office.run_grant SET allow_cancel=false WHERE principal_id=%s",
        (ALICE.value,),
    )
    assert service.read(SCOPE_A) == canceled
    with pytest.raises(RunUnavailable):
        service.cancel(SCOPE_A, "cancel", 0)
    assert admin.execute("SELECT count(*) FROM agent_office.run_receipt").fetchone() == (2,)


def test_run_fail_transition_persists_without_late_evidence(
    run_db: tuple[psycopg.Connection, str],
) -> None:
    admin, conn = run_db
    service = DurableRunService(PostgresRunUnitOfWork(conn))
    service.create(SCOPE_A, "create", Workflow.TWO_SPECIALISTS, db_tick(admin) + 60)
    service.claim(SCOPE_A, WORKER, 0, 30)
    prior = service.advance(SCOPE_A, WORKER, 1, 1, RESEARCH)
    admin.execute(
        "UPDATE agent_office.run_grant SET allow_advance=false WHERE principal_id=%s",
        (ALICE.value,),
    )
    with pytest.raises(RunUnavailable):
        service.fail(SCOPE_A, WORKER, 1, 2)
    assert service.read(SCOPE_A) == prior
    admin.execute(
        "UPDATE agent_office.run_grant SET allow_advance=true WHERE principal_id=%s",
        (ALICE.value,),
    )
    failed = service.fail(SCOPE_A, WORKER, 1, 2)
    assert failed.status is RunStatus.FAILED and failed.lease is None
    assert failed.evidence == (RESEARCH,) and failed.revision == 3
    assert DurableRunService(PostgresRunUnitOfWork(conn)).read(SCOPE_A) == failed
    with pytest.raises(RunConflict):
        service.advance(SCOPE_A, WORKER, 1, 3, ANALYSIS)


@contextmanager
def run_crash_child(
    home: Path,
    conninfo: str,
    operation: Literal["create", "cancel", "advance"],
    phase: Literal["precommit", "postcommit", "recover"],
    deadline: int,
    lease_expiry: int = 0,
) -> Generator[subprocess.Popen[bytes]]:
    """Private pipe, fresh child, no secret in argv/env/diagnostics."""
    home.mkdir(mode=0o700)
    backend = Path(__file__).resolve().parents[2]
    child = subprocess.Popen(
        [
            sys.executable,
            "-P",
            "-s",
            "-B",
            str(Path(__file__).resolve().with_name("run_crash_child.py")),
        ],
        cwd=backend,
        env={
            "PATH": os.environ["PATH"],
            "HOME": str(home),
            "LANG": "C.UTF-8",
            "PYTHONNOUSERSITE": "1",
            "PYTHONDONTWRITEBYTECODE": "1",
            "PYTHONSAFEPATH": "1",
            "PYTHONPATH": str(backend),
        },
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    try:
        pipe = child.stdin
        if pipe is None:
            pytest.fail("Private child stdin unavailable", pytrace=False)
        payload = json.dumps(
            {
                "conninfo": conninfo,
                "operation": operation,
                "phase": phase,
                "deadline": deadline,
                "lease_expiry": lease_expiry,
            }
        ).encode("utf-8")
        if len(payload) > 16_384:
            pytest.fail("Private child payload exceeded bound", pytrace=False)
        try:
            pipe.write(payload)
            pipe.close()
        except OSError:
            pytest.fail("Private child input failed", pytrace=False)
        finally:
            child.stdin = None
        yield child
    finally:
        if child.poll() is None:
            # Cleanup for a failed harness; never count it as a crash proof.
            child.terminate()
            try:
                child.communicate(timeout=3)
            except subprocess.TimeoutExpired:
                child.kill()
                child.communicate(timeout=3)
        else:
            child.communicate(timeout=3)


def expect_crash_marker(child: subprocess.Popen[bytes], phase: str) -> None:
    stdout = child.stdout
    if stdout is None:
        pytest.fail("Owned child marker pipe unavailable", pytrace=False)
    expected = f"AO110 {phase} {child.pid}\n".encode("ascii")
    deadline = time.monotonic() + 7
    received = b""
    with selectors.DefaultSelector() as selector:
        selector.register(stdout, selectors.EVENT_READ)
        while len(received) < len(expected) and time.monotonic() < deadline:
            ready = selector.select(max(0, deadline - time.monotonic()))
            if not ready:
                break
            chunk = os.read(stdout.fileno(), 256)
            if not chunk:
                break
            received += chunk
    if received != expected:
        pytest.fail("Owned child did not emit expected fixed marker", pytrace=False)


def finish_crash_child(child: subprocess.Popen[bytes], *, crash: bool) -> None:
    if crash:
        if child.poll() is not None:
            pytest.fail("Crash child exited before owned SIGKILL", pytrace=False)
        child.kill()
    try:
        output, errors = child.communicate(timeout=5)
    except subprocess.TimeoutExpired:
        pytest.fail("Owned child did not exit within bound", pytrace=False)
    # Do not echo even unexpected output.
    assert (not output and not errors) is True
    assert child.returncode == (-signal.SIGKILL if crash else 0)


def writer_backend(admin: psycopg.Connection) -> tuple[int, str, bool] | None:
    rows = admin.execute(
        "SELECT pid,state,backend_xid IS NOT NULL FROM pg_stat_activity "
        "WHERE application_name='ao_run_uow' AND usename='ao_test_writer'"
    ).fetchall()
    assert len(rows) <= 1
    if not rows:
        return None
    return rows[0]


def wait_writer_gone(admin: psycopg.Connection, pid: int | None) -> None:
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        remaining = writer_backend(admin)
        old_locks = (
            admin.execute("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=%s)", (pid,)).fetchone()
            if pid is not None
            else (False,)
        )
        if remaining is None and old_locks == (False,):
            return
        time.sleep(0.025)
    pytest.fail("Disposable writer connection or locks did not disappear", pytrace=False)


def observe_precommit(admin: psycopg.Connection) -> int:
    session = writer_backend(admin)
    assert session is not None
    pid, state, has_xid = session
    assert state == "idle in transaction" and has_xid is True
    # Both actual writes acquired RowExclusive locks; no private repo hook.
    assert admin.execute(
        "SELECT count(DISTINCT relation) FROM pg_locks WHERE pid=%s AND granted "
        "AND mode='RowExclusiveLock' AND relation IN "
        "('agent_office.run'::regclass,'agent_office.run_receipt'::regclass)",
        (pid,),
    ).fetchone() == (2,)
    return pid


def assert_crash_state(admin: psycopg.Connection, expected: Run | None, receipt_count: int) -> None:
    # Independent MVCC read, no row lock or application service blocking on writer.
    args = (ALICE.value, SPACE_A.value, RUN_A.value)
    row = admin.execute(
        "SELECT workflow,deadline,status,revision,fence,evidence_count,"
        "lease_owner,lease_expires_at "
        "FROM agent_office.run WHERE principal_id=%s AND space_id=%s AND run_id=%s",
        args,
    ).fetchone()
    receipts = admin.execute(
        "SELECT operation,workflow,deadline,status,revision,fence,evidence_count "
        "FROM agent_office.run_receipt WHERE principal_id=%s AND space_id=%s AND run_id=%s "
        "ORDER BY operation",
        args,
    ).fetchall()
    if expected is None:
        assert row is None
        assert receipt_count == 0
    else:
        assert row == (
            expected.workflow.value,
            expected.deadline,
            expected.status.value,
            expected.revision,
            expected.fence,
            len(expected.evidence),
            None if expected.lease is None else expected.lease.owner.value,
            None if expected.lease is None else expected.lease.expires_at,
        )
        original = (
            "create",
            expected.workflow.value,
            expected.deadline,
            "queued",
            0,
            0,
            0,
        )
        if receipt_count == 1:
            assert receipts == [original]
        else:
            assert receipt_count == 2 and expected.status is RunStatus.CANCELED
            assert receipts == [
                (
                    "cancel",
                    expected.workflow.value,
                    expected.deadline,
                    "canceled",
                    expected.revision,
                    expected.fence,
                    len(expected.evidence),
                ),
                original,
            ]
    assert len(receipts) == receipt_count
    # All records in this disposable fixture are for the one scoped run.
    assert admin.execute("SELECT count(*) FROM agent_office.run").fetchone() == (
        0 if expected is None else 1,
    )
    assert admin.execute("SELECT count(*) FROM agent_office.run_receipt").fetchone() == (
        receipt_count,
    )


@pytest.mark.parametrize(
    ("operation", "phase"),
    [
        ("create", "precommit"),
        ("create", "postcommit"),
        ("cancel", "precommit"),
        ("cancel", "postcommit"),
    ],
    ids=["create-precommit", "create-postcommit", "cancel-precommit", "cancel-postcommit"],
)
def test_run_process_crash_create_or_cancel(
    run_db: tuple[psycopg.Connection, str],
    tmp_path: Path,
    operation: Literal["create", "cancel"],
    phase: Literal["precommit", "postcommit"],
) -> None:
    """Given a command; When the process dies at a barrier; Then recover exact receipt."""
    admin, conn = run_db
    deadline = db_tick(admin) + 120
    service = DurableRunService(PostgresRunUnitOfWork(conn))
    before: Run | None = None
    before_receipts = 0
    after = Run(SCOPE_A, Workflow.TWO_SPECIALISTS, deadline)
    after_receipts = 1
    if operation == "cancel":
        service.create(SCOPE_A, "ao110-create", Workflow.TWO_SPECIALISTS, deadline)
        service.claim(SCOPE_A, WORKER, 0, 30)
        before = service.advance(SCOPE_A, WORKER, 1, 1, RESEARCH)
        before_receipts = 1
        after = Run(
            SCOPE_A, Workflow.TWO_SPECIALISTS, deadline, RunStatus.CANCELED, 3, 1, None, (RESEARCH,)
        )
        after_receipts = 2
    assert_crash_state(admin, before, before_receipts)
    with run_crash_child(tmp_path / "first", conn, operation, phase, deadline) as child:
        expect_crash_marker(child, phase.upper())
        owned_pid = child.pid
        if phase == "precommit":
            backend_pid = observe_precommit(admin)
            assert_crash_state(admin, before, before_receipts)
        else:
            backend_pid = None
            wait_writer_gone(admin, None)
            assert_crash_state(admin, after, after_receipts)
        finish_crash_child(child, crash=True)
    wait_writer_gone(admin, backend_pid)
    if phase == "precommit":
        assert_crash_state(admin, before, before_receipts)
    else:
        assert_crash_state(admin, after, after_receipts)
    with run_crash_child(tmp_path / "recovered", conn, operation, "recover", deadline) as recovery:
        assert recovery.pid != owned_pid
        expect_crash_marker(recovery, "RECOVERED")
        finish_crash_child(recovery, crash=False)
    wait_writer_gone(admin, None)
    assert_crash_state(admin, after, after_receipts)
    assert service.read(SCOPE_A) == after


def test_run_process_crash_advance_reconciles_read_only(
    run_db: tuple[psycopg.Connection, str], tmp_path: Path
) -> None:
    """Given committed evidence and lost response, recover by fresh read, never retry advance."""
    admin, conn = run_db
    deadline = db_tick(admin) + 120
    service = DurableRunService(PostgresRunUnitOfWork(conn))
    service.create(SCOPE_A, "ao110-create", Workflow.TWO_SPECIALISTS, deadline)
    claimed = service.claim(SCOPE_A, WORKER, 0, 30)
    assert claimed.lease is not None
    expected = Run(
        SCOPE_A,
        Workflow.TWO_SPECIALISTS,
        deadline,
        RunStatus.RUNNING,
        2,
        1,
        claimed.lease,
        (RESEARCH,),
    )
    with run_crash_child(
        tmp_path / "first", conn, "advance", "postcommit", deadline, claimed.lease.expires_at
    ) as child:
        expect_crash_marker(child, "POSTCOMMIT")
        owned_pid = child.pid
        wait_writer_gone(admin, None)
        assert_crash_state(admin, expected, 1)
        finish_crash_child(child, crash=True)
    with run_crash_child(
        tmp_path / "recovered", conn, "advance", "recover", deadline, claimed.lease.expires_at
    ) as recovery:
        assert recovery.pid != owned_pid
        expect_crash_marker(recovery, "RECOVERED")
        finish_crash_child(recovery, crash=False)
    wait_writer_gone(admin, None)
    assert_crash_state(admin, expected, 1)
    assert service.read(SCOPE_A) == expected


@pytest.fixture
def run_reader_db(
    run_db: tuple[psycopg.Connection, str],
) -> Iterator[tuple[psycopg.Connection, str, str, str]]:
    """Fixture credentials only; exact column grants, no writer inheritance."""
    admin, writer = run_db
    secret = secrets.token_urlsafe(32)
    admin.execute(
        sql.SQL(
            "CREATE ROLE ao_test_run_reader LOGIN PASSWORD {} NOSUPERUSER NOCREATEDB "
            "NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS"
        ).format(sql.Literal(secret))
    )
    try:
        admin.execute("GRANT USAGE ON SCHEMA agent_office TO ao_test_run_reader")
        admin.execute(
            "GRANT SELECT (principal_id, space_id, status) ON agent_office.space_membership "
            "TO ao_test_run_reader"
        )
        admin.execute(
            "GRANT SELECT (principal_id, space_id, allow_read) ON agent_office.run_grant "
            "TO ao_test_run_reader"
        )
        admin.execute(
            "GRANT SELECT (principal_id, space_id, run_id, workflow, status, revision) "
            "ON agent_office.run TO ao_test_run_reader"
        )
        yield (
            admin,
            writer,
            make_conninfo(writer, user="ao_test_run_reader", password=secret),
            secret,
        )
    finally:
        admin.execute("DROP OWNED BY ao_test_run_reader")
        admin.execute("DROP ROLE ao_test_run_reader")


@pytest.mark.anyio
async def test_real_run_snapshot_scoped_http_and_states(
    run_reader_db: tuple[psycopg.Connection, str, str, str],
    tmp_path: Path,
) -> None:
    # Given real TLS PG with exact synthetic grants, when the actual ASGI GET reads a
    # durable run, then the closed view follows authoritative state, not caller claims.
    admin, writer, _, secret = run_reader_db
    service = DurableRunService(PostgresRunUnitOfWork(writer))
    deadline = db_tick(admin) + 90
    service.create(SCOPE_A, "snapshot-a", Workflow.TWO_SPECIALISTS, deadline)
    service.create(SCOPE_B, "snapshot-b", Workflow.TWO_SPECIALISTS, deadline)
    # Same UUID in the same Space under another principal; never select by RunId alone.
    admin.execute(
        "INSERT INTO agent_office.space_membership VALUES (%s,%s,'active','member')",
        (BOB.value, SPACE_A.value),
    )
    admin.execute(
        "INSERT INTO agent_office.run_grant VALUES (%s,%s,true,true,true,true,true)",
        (BOB.value, SPACE_A.value),
    )
    service.create(
        RunScope(BOB, SPACE_A, RUN_A),
        "snapshot-other-principal",
        Workflow.TWO_SPECIALISTS,
        deadline,
    )
    source, key = _space_source(tmp_path)
    source.update(
        {
            "AGENT_OFFICE_RUN_DB_READER": "ao_test_run_reader",
            "AGENT_OFFICE_RUN_DB_PASSWORD": secret,
        }
    )
    token = _jwt(key, actor_id=BOB.as_text())
    headers = {"Authorization": f"Bearer {token}"}
    path = f"/api/v1/spaces/{SPACE_A.as_text()}/runs/{RUN_A.as_text()}"
    foreign = f"/api/v1/spaces/{SPACE_B.as_text()}/runs/{RUN_A.as_text()}"
    app = create_app(Settings(allowed_origins=("https://allowed.example.test",)), source=source)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://testserver"
    ) as client:

        async def check(expected: str, revision: int, url: str = path) -> None:
            response = await client.get(url, headers=headers)
            assert response.status_code == 200
            assert response.headers["cache-control"] == "no-store"
            assert response.json() == {
                "id": url.rsplit("/", 1)[1],
                "spaceId": SPACE_A.as_text(),
                "status": expected,
                "workflowVersion": "synthetic-two-specialists@1",
                "revision": revision,
            }

        await check("queued", 0)
        service.claim(SCOPE_A, WORKER, 0, 60)
        await check("running", 1)
        service.advance(SCOPE_A, WORKER, 1, 1, RESEARCH)
        service.advance(SCOPE_A, WORKER, 1, 2, ANALYSIS)
        await check("completed", 3)
        denied = await client.get(foreign, headers=headers)
        absent = await client.get(
            f"/api/v1/spaces/{SPACE_A.as_text()}/runs/not-a-run", headers=headers
        )
        assert denied.status_code == absent.status_code == 404
        assert denied.json() == absent.json()
        assert (await client.get(path + "?actor=synthetic", headers=headers)).status_code == 400
        assert (await client.get(path)).status_code == 401
        now = int(time.time())
        expired = _jwt(key, iat=now - 120, nbf=now - 110, exp=now - 1)
        invalid = await client.request(
            "GET",
            "/api/v1/spaces/bad/runs/invalid?x=1",
            headers={"Authorization": f"Bearer {expired}"},
            content=b"synthetic",
        )
        assert invalid.status_code == 401 and invalid.headers["www-authenticate"] == "Bearer"
        duplicate = await client.get(
            path,
            headers=[("Authorization", f"Bearer {token}"), ("Authorization", f"Bearer {token}")],
        )
        assert duplicate.status_code == 401
        unconfigured = create_app(
            Settings(),
            source={k: v for k, v in source.items() if k != "AGENT_OFFICE_RUN_DB_PASSWORD"},
        )
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=unconfigured), base_url="http://testserver"
        ) as without_reader:
            assert (await without_reader.get(path, headers=headers)).status_code == 503
            assert (
                await without_reader.get("/api/v1/spaces/" + SPACE_A.as_text(), headers=headers)
            ).status_code == 200
        canceled_scope = RunScope(ALICE, SPACE_A, RUN_B)
        canceled_path = f"/api/v1/spaces/{SPACE_A.as_text()}/runs/{RUN_B.as_text()}"
        service.create(canceled_scope, "snapshot-cancel", Workflow.TWO_SPECIALISTS, deadline)
        service.cancel(canceled_scope, "snapshot-cancel-op", 0)
        await check("canceled", 1, canceled_path)
        fail_id = RunId.parse("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")
        fail_scope = RunScope(ALICE, SPACE_A, fail_id)
        service.create(fail_scope, "snapshot-fail", Workflow.TWO_SPECIALISTS, deadline)
        service.claim(fail_scope, WORKER, 0, 60)
        service.fail(fail_scope, WORKER, 1, 1)
        await check("failed", 2, f"/api/v1/spaces/{SPACE_A.as_text()}/runs/{fail_id.as_text()}")
        admin.execute(
            "UPDATE agent_office.run_grant SET allow_read=false "
            "WHERE principal_id=%s AND space_id=%s",
            (ALICE.value, SPACE_A.value),
        )
        assert (await client.get(path, headers=headers)).json() == denied.json()
        assert (
            await client.get("/api/v1/spaces/" + SPACE_A.as_text(), headers=headers)
        ).status_code == 200
        admin.execute(
            "DELETE FROM agent_office.run_grant WHERE principal_id=%s AND space_id=%s",
            (ALICE.value, SPACE_A.value),
        )
        assert (await client.get(path, headers=headers)).json() == denied.json()
        admin.execute(
            "INSERT INTO agent_office.run_grant VALUES (%s,%s,true,true,true,true,true)",
            (ALICE.value, SPACE_A.value),
        )
        await check("completed", 3)
        admin.execute(
            "UPDATE agent_office.run_grant SET allow_read=true "
            "WHERE principal_id=%s AND space_id=%s",
            (ALICE.value, SPACE_A.value),
        )
        admin.execute(
            "UPDATE agent_office.space_membership SET status='revoked' "
            "WHERE principal_id=%s AND space_id=%s",
            (ALICE.value, SPACE_A.value),
        )
        assert (await client.get(path, headers=headers)).json() == denied.json()
        admin.execute(
            "UPDATE agent_office.subject_binding SET active=false WHERE issuer=%s", (ISSUER_A,)
        )
        assert (await client.get(path, headers=headers)).status_code == 401
        assert (await client.get("/health")).json() == {"status": "ok"}


def test_run_reader_fixture_has_only_projection_capabilities(
    run_reader_db: tuple[psycopg.Connection, str, str, str],
) -> None:
    admin, writer, reader, _ = run_reader_db
    DurableRunService(PostgresRunUnitOfWork(writer)).create(
        SCOPE_A,
        "snapshot-grant",
        Workflow.TWO_SPECIALISTS,
        db_tick(admin) + 60,
    )
    with psycopg.connect(reader, autocommit=True) as connection:
        assert connection.execute("SELECT status,revision FROM agent_office.run").fetchone() == (
            "queued",
            0,
        )
        assert connection.execute(
            "SELECT pg_has_role(current_user, 'ao_test_writer', 'MEMBER')"
        ).fetchone() == (False,)
        for statement in (
            "SELECT deadline FROM agent_office.run",
            "SELECT * FROM agent_office.run_receipt",
            "SELECT * FROM agent_office.subject_binding",
            "SELECT allow_create FROM agent_office.run_grant",
            "UPDATE agent_office.run SET revision=0",
            "DELETE FROM agent_office.run",
            "INSERT INTO agent_office.run DEFAULT VALUES",
            "SELECT status FROM agent_office.run FOR UPDATE",
            "CREATE TABLE agent_office.forbidden (id integer)",
            "SELECT agent_office.lock_run_grant(NULL,NULL,'read')",
        ):
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                connection.execute(cast(LiteralString, statement))


def test_run_reader_snapshot_revocation_and_tls_failure(
    run_reader_db: tuple[psycopg.Connection, str, str, str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.contexts.runs.adapters.postgres_run_read import PostgresRunReadRepository

    admin, writer, reader, _ = run_reader_db
    DurableRunService(PostgresRunUnitOfWork(writer)).create(
        SCOPE_A,
        "snapshot-race",
        Workflow.TWO_SPECIALISTS,
        db_tick(admin) + 60,
    )
    repo = PostgresRunReadRepository(reader)
    assert repo.read(SCOPE_A) is not None
    # Two connections: pending revoke does not row-lock/block this SELECT. After commit
    # a fresh READ COMMITTED statement denies. No claim that prior snapshots are withdrawn.
    with admin.transaction():
        admin.execute(
            "UPDATE agent_office.run_grant SET allow_read=false "
            "WHERE principal_id=%s AND space_id=%s",
            (ALICE.value, SPACE_A.value),
        )
        assert repo.read(SCOPE_A) is not None
    assert repo.read(SCOPE_A) is None
    broken = PostgresRunReadRepository(make_conninfo(reader, host="localhost"))
    with pytest.raises(PersistenceUnavailable, match="^Persistence unavailable$"):
        broken.read(SCOPE_A)
    monkeypatch.setenv("PGHOSTADDR", "192.0.2.1")
    with pytest.raises(PersistenceUnavailable, match="^Persistence unavailable$"):
        repo.read(SCOPE_A)
