"""AO116A BDD C1–C8: real disposable PG TLS, no product HTTP or external effect."""

import os
import secrets
import time
from collections.abc import Generator, Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from hashlib import sha256
from pathlib import Path
from threading import Barrier
from typing import LiteralString, cast
from uuid import UUID

import psycopg
import pytest
from psycopg import sql
from psycopg.conninfo import make_conninfo

# Reuse only the existing disposable fixture without modifying its migration or grants.
from test_postgres import (  # noqa: F401
    ALICE,
    BOB,
    RUN_A,
    RUN_B,
    SCOPE_A,
    SCOPE_B,
    SPACE_A,
    SPACE_B,
    WORKER,
    connections,
    db,
    db_tick,
    run_db,
    wait_for_run_lock,
)

from app.contexts.runs.adapters.postgres_runs import PostgresRunUnitOfWork
from app.contexts.runs.application.durable_runs import DurableRunService
from app.contexts.runs.domain.run import MAX_TIME, RunScope, RunStatus, Workflow

pytestmark = pytest.mark.postgres
MIGRATIONS = Path(__file__).resolve().parents[2] / "migrations"
SIGNATURE = "agent_office.create_synthetic_run(uuid,uuid,uuid,text,text,bigint)"
CALL = "SELECT * FROM agent_office.create_synthetic_run(%s,%s,%s,%s,%s,%s)"
WORKFLOW = Workflow.TWO_SPECIALISTS.value


def migration(admin: psycopg.Connection, direction: str) -> None:
    path = MIGRATIONS / f"0003_create_run_capability.{direction}.sql"
    admin.execute("SET ROLE ao_test_migrator")
    try:
        admin.execute(cast(LiteralString, path.read_text()))
    finally:
        admin.execute("RESET ROLE")


@contextmanager
def capability(admin: psycopg.Connection) -> Generator[None]:
    if not (MIGRATIONS / "0003_create_run_capability.up.sql").is_file():
        yield  # Existing schema is the real RED witness, not an import/setup error.
        return
    migration(admin, "up")
    try:
        yield
    finally:
        migration(admin, "down")


def test_create_capability_exists_after_available_migrations(
    run_db: tuple[psycopg.Connection, str],  # noqa: F811 (pytest fixture name)
) -> None:
    admin, _ = run_db
    with capability(admin):
        result = admin.execute("SELECT to_regprocedure(%s) IS NOT NULL", (SIGNATURE,)).fetchone()
        assert result == (True,), "CREATE-only database capability is absent"


@pytest.fixture
def creator(
    run_db: tuple[psycopg.Connection, str],  # noqa: F811 (pytest fixture name)
) -> Iterator[tuple[psycopg.Connection, str, str]]:
    admin, writer = run_db
    if not (MIGRATIONS / "0003_create_run_capability.up.sql").is_file():
        pytest.skip("Dependent capability cases await first migration RED")
    with capability(admin):
        secret = secrets.token_urlsafe(32)
        admin.execute(
            sql.SQL(
                "CREATE ROLE ao_test_creator LOGIN PASSWORD {} NOSUPERUSER NOCREATEDB "
                "NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS"
            ).format(sql.Literal(secret))
        )
        try:
            admin.execute("GRANT USAGE ON SCHEMA agent_office TO ao_test_creator")
            admin.execute(
                "GRANT EXECUTE ON FUNCTION agent_office.create_synthetic_run"
                "(uuid,uuid,uuid,text,text,bigint) TO ao_test_creator"
            )
            yield admin, writer, make_conninfo(writer, user="ao_test_creator", password=secret)
        finally:
            admin.execute("DROP OWNED BY ao_test_creator")
            admin.execute("DROP ROLE ao_test_creator")


def invoke(conn: str, scope: RunScope, key: str, deadline: int) -> tuple:
    with psycopg.connect(
        conn,
        autocommit=True,
        connect_timeout=3,
        options="-c statement_timeout=6000 -c lock_timeout=4500",
        application_name="ao_create_capability",
    ) as connection:
        row = connection.execute(
            CALL,
            (scope.principal.value, scope.space.value, scope.run.value, WORKFLOW, key, deadline),
        ).fetchone()
        assert row is not None
        return row


def expected(scope: RunScope, deadline: int) -> tuple:
    return (
        scope.principal.value,
        scope.space.value,
        scope.run.value,
        WORKFLOW,
        deadline,
        "queued",
        0,
    )


def test_capability_owner_and_execute_only_role(
    creator: tuple[psycopg.Connection, str, str],
) -> None:
    admin, _, conn = creator
    info = admin.execute(
        "SELECT p.prosecdef,p.proconfig,r.rolname,r.rolcanlogin,r.rolsuper,"
        "r.rolcreatedb,r.rolcreaterole,r.rolreplication,r.rolbypassrls "
        "FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner WHERE p.oid=to_regprocedure(%s)",
        (SIGNATURE,),
    ).fetchone()
    assert info == (
        True,
        ["search_path=pg_catalog"],
        "ao_test_migrator",
        False,
        False,
        False,
        False,
        False,
        False,
    )
    assert admin.execute(
        "SELECT EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL "
        "aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a "
        "WHERE p.oid=to_regprocedure(%s) AND a.grantee=0 AND a.privilege_type='EXECUTE')",
        (SIGNATURE,),
    ).fetchone() == (False,)
    with psycopg.connect(conn, autocommit=True) as c:
        assert c.execute(
            "SELECT pg_has_role(current_user,'ao_test_writer','MEMBER')"
        ).fetchone() == (False,)
        for statement in (
            "SELECT * FROM agent_office.run",
            "SELECT * FROM agent_office.run_receipt",
            "SELECT * FROM agent_office.run_grant",
            "SELECT * FROM agent_office.space_membership",
            "SELECT * FROM agent_office.subject_binding",
            "INSERT INTO agent_office.run DEFAULT VALUES",
            "INSERT INTO agent_office.run_receipt DEFAULT VALUES",
            "UPDATE agent_office.run SET revision=0",
            "DELETE FROM agent_office.run",
            "SELECT agent_office.lock_run_grant(NULL,NULL,'create')",
            "CREATE TABLE agent_office.forbidden(id integer)",
            "SET ROLE ao_test_writer",
        ):
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                c.execute(cast(LiteralString, statement))
    ungranted = make_conninfo(
        conn, user="ao_test_reader", password=os.environ["AO_PG_READER_SECRET"]
    )
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        invoke(ungranted, SCOPE_A, "public-denied", db_tick(admin) + 60)
    assert invoke(conn, SCOPE_A, "allowed", db_tick(admin) + 60)[-2:] == ("queued", 0)


@pytest.mark.parametrize(
    ("index", "value"),
    [
        (0, None),
        (1, None),
        (2, None),
        (0, UUID(int=0)),
        (1, UUID(int=0)),
        (2, UUID(int=0)),
        (2, UUID("66666666-6666-4666-0666-666666666666")),
        (0, UUID("66666666-6666-4666-0666-666666666666")),
        (1, UUID("66666666-6666-4666-0666-666666666666")),
        (3, None),
        (3, "other"),
        (4, None),
        (4, ""),
        (4, "a" * 65),
        (4, "é"),
        (4, "a\n"),
        (5, None),
        (5, 0),
        (5, MAX_TIME + 1),
    ],
)
def test_capability_invalid_arguments_fail_without_mutation(
    creator: tuple[psycopg.Connection, str, str],
    index: int,
    value: object,
) -> None:
    admin, _, conn = creator
    args: list[object] = [
        ALICE.value,
        SPACE_A.value,
        RUN_A.value,
        WORKFLOW,
        "valid",
        db_tick(admin) + 60,
    ]
    args[index] = value
    with (
        psycopg.connect(conn, autocommit=True) as c,
        pytest.raises(psycopg.errors.InvalidParameterValue),
    ):
        c.execute(CALL, args)
    assert admin.execute("SELECT count(*) FROM agent_office.run").fetchone() == (0,)
    assert admin.execute("SELECT count(*) FROM agent_office.run_receipt").fetchone() == (0,)


@pytest.mark.parametrize("field", ["allow_create", "allow_read", "membership", "missing"])
def test_capability_denies_without_both_grants_and_active_membership(
    creator: tuple[psycopg.Connection, str, str],
    field: str,
) -> None:
    admin, _, conn = creator
    if field in ("allow_create", "allow_read"):
        admin.execute(
            sql.SQL(
                "UPDATE agent_office.run_grant SET {}=false WHERE principal_id=%s AND space_id=%s"
            ).format(sql.Identifier(field)),
            (ALICE.value, SPACE_A.value),
        )
    elif field == "membership":
        admin.execute(
            "UPDATE agent_office.space_membership SET status='revoked' "
            "WHERE principal_id=%s AND space_id=%s",
            (ALICE.value, SPACE_A.value),
        )
    else:
        admin.execute(
            "DELETE FROM agent_office.run_grant WHERE principal_id=%s AND space_id=%s",
            (ALICE.value, SPACE_A.value),
        )
    with pytest.raises(psycopg.errors.InsufficientPrivilege, match="Run unavailable"):
        invoke(conn, SCOPE_A, "denied", db_tick(admin) + 60)
    assert admin.execute("SELECT count(*) FROM agent_office.run").fetchone() == (0,)


def test_creator_and_existing_writer_replay_original_receipt(
    creator: tuple[psycopg.Connection, str, str],
) -> None:
    admin, writer, conn = creator
    service = DurableRunService(PostgresRunUnitOfWork(writer))
    deadline = db_tick(admin) + 60
    originally = service.create(SCOPE_A, "writer-first", Workflow.TWO_SPECIALISTS, deadline)
    assert invoke(conn, SCOPE_A, "writer-first", deadline) == expected(SCOPE_A, deadline)
    assert invoke(conn, SCOPE_B, "writer-first", deadline) == expected(SCOPE_B, deadline)
    assert (
        service.create(SCOPE_B, "writer-first", Workflow.TWO_SPECIALISTS, deadline).status
        is RunStatus.QUEUED
    )
    service.cancel(SCOPE_A, "cancel-a", 0)
    assert invoke(conn, SCOPE_A, "writer-first", deadline) == expected(SCOPE_A, deadline)
    assert originally.status is RunStatus.QUEUED
    digest = sha256(f"v1:create:{RUN_A.as_text()}:{deadline}".encode("ascii")).hexdigest()
    assert admin.execute(
        "SELECT intent FROM agent_office.run_receipt WHERE principal_id=%s AND operation='create'",
        (ALICE.value,),
    ).fetchone() == (digest,)
    for scope, key, due in (
        (SCOPE_A, "writer-first", deadline + 1),
        (RunScope(ALICE, SPACE_A, RUN_B), "writer-first", deadline),
        (SCOPE_A, "different-key", deadline),
    ):
        with pytest.raises(psycopg.errors.UniqueViolation, match="Run conflict"):
            invoke(conn, scope, key, due)
    assert admin.execute("SELECT count(*) FROM agent_office.run").fetchone() == (2,)


@pytest.mark.parametrize("divergent", [False, True])
def test_creator_concurrent_replay_or_conflict(
    creator: tuple[psycopg.Connection, str, str],
    divergent: bool,
) -> None:
    admin, _, conn = creator
    deadline = db_tick(admin) + 60
    barrier = Barrier(2)

    def attempt(scope: RunScope) -> tuple | str:
        barrier.wait(timeout=5)
        try:
            return invoke(conn, scope, "race", deadline)
        except psycopg.errors.UniqueViolation:
            return "conflict"

    other = RunScope(ALICE, SPACE_A, RUN_B) if divergent else SCOPE_A
    with ThreadPoolExecutor(max_workers=2) as pool:
        a = pool.submit(attempt, SCOPE_A)
        b = pool.submit(attempt, other)
        results = [a.result(timeout=10), b.result(timeout=10)]
    if divergent:
        assert results.count("conflict") == 1
    else:
        assert results == [expected(SCOPE_A, deadline)] * 2
    assert admin.execute("SELECT count(*) FROM agent_office.run").fetchone() == (1,)
    assert admin.execute("SELECT count(*) FROM agent_office.run_receipt").fetchone() == (1,)


def test_creator_receipt_failure_rolls_back_and_retry_succeeds(
    creator: tuple[psycopg.Connection, str, str],
) -> None:
    admin, _, conn = creator
    deadline = db_tick(admin) + 60
    admin.execute(
        "ALTER TABLE agent_office.run_receipt ADD CONSTRAINT fixture_failure "
        "CHECK (false) NOT VALID"
    )
    try:
        with pytest.raises(psycopg.errors.CheckViolation, match="Run operation failed"):
            invoke(conn, SCOPE_A, "rollback", deadline)
        assert admin.execute("SELECT count(*) FROM agent_office.run").fetchone() == (0,)
        assert admin.execute("SELECT count(*) FROM agent_office.run_receipt").fetchone() == (0,)
    finally:
        admin.execute("ALTER TABLE agent_office.run_receipt DROP CONSTRAINT fixture_failure")
    assert invoke(conn, SCOPE_A, "rollback", deadline) == expected(SCOPE_A, deadline)


def test_capability_roundtrip_preserves_existing_rows(
    run_db: tuple[psycopg.Connection, str],  # noqa: F811 (pytest fixture name)
) -> None:
    admin, writer = run_db
    if not (MIGRATIONS / "0003_create_run_capability.up.sql").is_file():
        pytest.skip("Dependent capability cases await first migration RED")
    deadline = db_tick(admin) + 60
    service = DurableRunService(PostgresRunUnitOfWork(writer))
    original = service.create(SCOPE_A, "preexisting", Workflow.TWO_SPECIALISTS, deadline)
    for _ in range(2):
        with capability(admin):
            assert admin.execute(
                "SELECT to_regprocedure(%s) IS NOT NULL", (SIGNATURE,)
            ).fetchone() == (True,)
            assert service.read(SCOPE_A) == original
        assert admin.execute("SELECT to_regprocedure(%s) IS NULL", (SIGNATURE,)).fetchone() == (
            True,
        )
        assert (
            service.create(SCOPE_A, "preexisting", Workflow.TWO_SPECIALISTS, deadline) == original
        )


def test_expired_replay_and_fresh_deadline(creator: tuple[psycopg.Connection, str, str]) -> None:
    admin, _, conn = creator
    deadline = db_tick(admin) + 2
    assert invoke(conn, SCOPE_A, "expires", deadline) == expected(SCOPE_A, deadline)
    limit = time.monotonic() + 5
    while db_tick(admin) < deadline:
        assert time.monotonic() < limit
        time.sleep(0.02)
    assert invoke(conn, SCOPE_A, "expires", deadline) == expected(SCOPE_A, deadline)
    with pytest.raises(psycopg.errors.UniqueViolation, match="Run conflict"):
        invoke(conn, RunScope(ALICE, SPACE_A, RUN_B), "late", deadline)


def test_revoke_committed_before_waiting_create_denies(
    creator: tuple[psycopg.Connection, str, str],
) -> None:
    admin, _, conn = creator
    deadline = db_tick(admin) + 60
    with ThreadPoolExecutor(max_workers=1) as pool:
        with admin.transaction():
            admin.execute(
                "UPDATE agent_office.space_membership SET status='revoked' "
                "WHERE principal_id=%s AND space_id=%s",
                (ALICE.value, SPACE_A.value),
            )
            future = pool.submit(invoke, conn, SCOPE_A, "waiting", deadline)
            wait_for_run_lock(admin, "ao_create_capability")
        with pytest.raises(psycopg.errors.InsufficientPrivilege, match="Run unavailable"):
            future.result(timeout=10)
    assert admin.execute("SELECT count(*) FROM agent_office.run").fetchone() == (0,)


def test_create_first_holds_authority_until_commit_and_replay_denies(
    creator: tuple[psycopg.Connection, str, str],
) -> None:
    admin, _, conn = creator
    deadline = db_tick(admin) + 60
    with psycopg.connect(conn, autocommit=True) as c:
        with c.transaction():
            row = c.execute(
                CALL, (ALICE.value, SPACE_A.value, RUN_A.value, WORKFLOW, "first", deadline)
            ).fetchone()
            assert row == expected(SCOPE_A, deadline)
            # Independent admin session cannot acquire the authority's row lock now.
            with pytest.raises(psycopg.errors.LockNotAvailable):
                with admin.transaction():
                    admin.execute("SET LOCAL lock_timeout='150ms'")
                    admin.execute(
                        "UPDATE agent_office.space_membership SET status='revoked' "
                        "WHERE principal_id=%s AND space_id=%s",
                        (ALICE.value, SPACE_A.value),
                    )
    admin.execute(
        "UPDATE agent_office.space_membership SET status='revoked' "
        "WHERE principal_id=%s AND space_id=%s",
        (ALICE.value, SPACE_A.value),
    )
    with pytest.raises(psycopg.errors.InsufficientPrivilege, match="Run unavailable"):
        invoke(conn, SCOPE_A, "first", deadline)
    assert admin.execute("SELECT count(*) FROM agent_office.run").fetchone() == (1,)


def test_creator_key_bounds_and_concurrent_same_run_distinct_keys(
    creator: tuple[psycopg.Connection, str, str],
) -> None:
    admin, _, conn = creator
    deadline = db_tick(admin) + 60
    assert invoke(conn, SCOPE_B, "a", deadline) == expected(SCOPE_B, deadline)
    barrier = Barrier(2)

    def attempt(key: str) -> tuple | str:
        barrier.wait(timeout=5)
        try:
            return invoke(conn, SCOPE_A, key, deadline)
        except psycopg.errors.UniqueViolation:
            return "conflict"

    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(attempt, "a" * 64)
        second = pool.submit(attempt, "b" * 64)
        results = [first.result(timeout=10), second.result(timeout=10)]
    assert results.count("conflict") == 1
    assert expected(SCOPE_A, deadline) in results
    assert admin.execute("SELECT count(*) FROM agent_office.run").fetchone() == (2,)
    assert admin.execute("SELECT count(*) FROM agent_office.run_receipt").fetchone() == (2,)


def test_existing_writer_and_creator_concurrent_same_intent(
    creator: tuple[psycopg.Connection, str, str],
) -> None:
    admin, writer, conn = creator
    deadline = db_tick(admin) + 60
    barrier = Barrier(2)

    def command() -> tuple:
        barrier.wait(timeout=5)
        return invoke(conn, SCOPE_A, "mixed", deadline)

    def existing_writer() -> RunStatus:
        barrier.wait(timeout=5)
        return (
            DurableRunService(PostgresRunUnitOfWork(writer))
            .create(SCOPE_A, "mixed", Workflow.TWO_SPECIALISTS, deadline)
            .status
        )

    with ThreadPoolExecutor(max_workers=2) as pool:
        a = pool.submit(command)
        b = pool.submit(existing_writer)
        assert a.result(timeout=10) == expected(SCOPE_A, deadline)
        assert b.result(timeout=10) is RunStatus.QUEUED
    assert admin.execute("SELECT count(*) FROM agent_office.run").fetchone() == (1,)
    assert admin.execute("SELECT count(*) FROM agent_office.run_receipt").fetchone() == (1,)


def test_capability_migration_rejects_superuser_owner(
    run_db: tuple[psycopg.Connection, str],  # noqa: F811 (pytest fixture)
) -> None:
    admin, _ = run_db
    if not (MIGRATIONS / "0003_create_run_capability.up.sql").is_file():
        pytest.skip("Dependent capability cases await first migration RED")
    try:
        with pytest.raises(psycopg.errors.RaiseException, match="restricted migration owner"):
            admin.execute(
                cast(LiteralString, (MIGRATIONS / "0003_create_run_capability.up.sql").read_text())
            )
    finally:
        admin.execute("ROLLBACK")
    assert admin.execute("SELECT to_regprocedure(%s) IS NULL", (SIGNATURE,)).fetchone() == (True,)
