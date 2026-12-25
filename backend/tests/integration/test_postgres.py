"""Real PostgreSQL migration and adapter checks using synthetic records only."""

import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import time
from collections.abc import Iterator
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

from app.adapters.postgres_read import PersistenceUnavailable, PostgresReadRepository
from app.application.get_space import GetSpace, SpaceUnavailable
from app.config import Settings
from app.domain.budget import MAX_BUDGET_MINOR, BudgetPreference, Currency
from app.domain.federated_identity import FederatedSubject
from app.domain.identifiers import PrincipalId, SpaceId
from app.domain.identity import Principal
from app.main import create_app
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
) -> Iterator[tuple[psycopg.Connection, PostgresReadRepository]]:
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
        yield admin, PostgresReadRepository(conninfo)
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


def test_scoped_snapshot_and_budget(db: tuple[psycopg.Connection, PostgresReadRepository]) -> None:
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
    db: tuple[psycopg.Connection, PostgresReadRepository],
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
    db: tuple[psycopg.Connection, PostgresReadRepository],
) -> None:
    admin, repo = db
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
    db: tuple[psycopg.Connection, PostgresReadRepository],
    statement: LiteralString,
    args: tuple[object, ...],
    error: type[psycopg.Error],
) -> None:
    admin, _ = db
    with pytest.raises(error):
        admin.execute(statement, args)


def test_read_role_cannot_write_and_operational_failure_sanitized(
    db: tuple[psycopg.Connection, PostgresReadRepository],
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
    db: tuple[psycopg.Connection, PostgresReadRepository],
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
    db: tuple[psycopg.Connection, PostgresReadRepository],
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
    db: tuple[psycopg.Connection, PostgresReadRepository],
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
        # Direct locked Playwright runner, with no credential-bearing argv.
        browser = subprocess.Popen(
            [
                "node",
                "node_modules/@playwright/test/cli.js",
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
