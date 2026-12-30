"""AO031 private durable read admission: real disposable PostgreSQL TLS only."""

import json
import os
import secrets
import subprocess
import sys
import time
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field, replace
from pathlib import Path
from threading import Barrier
from uuid import uuid4

import jwt
import psycopg
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from psycopg import sql
from psycopg.conninfo import make_conninfo
from test_postgres import (
    ALICE,
    BOB,
    RUN_A,
    RUN_B,
    SCOPE_A,
    SCOPE_B,
    SPACE_A,
    SPACE_B,
    db_tick,
    wait_for_run_lock,
)
from test_postgres import connections as connections
from test_postgres import db as db
from test_postgres import run_db as run_db

from app.contexts.runs.adapters.postgres_runs import PostgresRunUnitOfWork
from app.contexts.runs.application.durable_runs import DurableRunService
from app.contexts.runs.domain.run import RunScope, Workflow
from tests.integration.actor_provenance_lab import (
    ACCESS,
    WORKLOAD,
    AccessBinding,
    DelegationDenied,
    DelegationIssuer,
    RequestContext,
)
from tests.integration.durable_actor_provenance_lab import (
    DurableAuthority,
    RunProjection,
    create_lab_schema,
)

pytestmark = pytest.mark.postgres
_ROLE = "ao_r1b_authority"
_APP = "ao_r1b_read"


@dataclass(frozen=True)
class Binding:
    def lookup(self, subject: str) -> AccessBinding | None:
        if subject == "actor-a":
            return AccessBinding(subject, ALICE.as_text(), True)
        if subject == "actor-b":
            return AccessBinding(subject, BOB.as_text(), True)
        return None


@pytest.fixture(scope="module")
def keys() -> tuple[rsa.RSAPrivateKey, rsa.RSAPrivateKey, rsa.RSAPrivateKey]:
    return (
        rsa.generate_private_key(public_exponent=65537, key_size=2048),
        rsa.generate_private_key(public_exponent=65537, key_size=2048),
        rsa.generate_private_key(public_exponent=65537, key_size=2048),
    )


@dataclass(frozen=True)
class Invocation:
    proof: str = field(repr=False)
    workload: str = field(repr=False)
    context: RequestContext = field(repr=False)
    issued: int
    expires: int
    workload_jti: str = field(repr=False)


@dataclass(frozen=True)
class Lab:
    admin: psycopg.Connection = field(repr=False)
    connection: str = field(repr=False)
    keys: tuple[rsa.RSAPrivateKey, rsa.RSAPrivateKey, rsa.RSAPrivateKey] = field(repr=False)
    source_id: str = field(default_factory=lambda: str(uuid4()), repr=False)
    workload_id: str = field(default_factory=lambda: str(uuid4()), repr=False)

    def authority(self) -> DurableAuthority:
        return DurableAuthority(
            self.connection, self.keys[1].public_key(), self.keys[2].public_key()
        )

    def issue(
        self,
        context: RequestContext | None = None,
        *,
        actor: str = "actor-a",
        caller: str = "gateway-a",
        lifetime: int = 40,
        issued: int | None = None,
    ) -> Invocation:
        context = context or RequestContext(
            1, "run.read", SPACE_A.as_text(), RUN_A.as_text(), str(uuid4())
        )
        now = db_tick(self.admin) if issued is None else issued
        common = {"iat": now, "nbf": now, "exp": now + lifetime}
        access = jwt.encode(
            {
                **common,
                "iss": ACCESS.issuer,
                "aud": ACCESS.audience,
                "sub": actor,
                "jti": self.source_id,
            },
            self.keys[0],
            algorithm="RS256",
            headers={"typ": ACCESS.typ, "kid": ACCESS.kid},
        )
        workload = jwt.encode(
            {
                **common,
                "iss": WORKLOAD.issuer,
                "aud": WORKLOAD.audience,
                "sub": caller,
                "jti": self.workload_id,
            },
            self.keys[1],
            algorithm="RS256",
            headers={"typ": WORKLOAD.typ, "kid": WORKLOAD.kid},
        )
        issuer = DelegationIssuer(
            self.keys[0].public_key(),
            self.keys[1].public_key(),
            self.keys[2],
            Binding(),
            lambda: now,
        )
        return Invocation(
            issuer.issue(access, workload, context),
            workload,
            context,
            now,
            now + lifetime,
            self.workload_id,
        )

    def rows(self) -> list[tuple]:
        return self.admin.execute(
            "SELECT nonce::text, issuer, audience, version, operation, principal_id::text, "
            "workload, workload_jti::text, workload_iat, space_id::text, run_id::text, "
            "intent, source_iat, source_exp, workload_exp, proof_iat, proof_exp, "
            "observed, retain_until, disposition FROM ao_r1b_lab.admission ORDER BY nonce"
        ).fetchall()


@pytest.fixture
def lab(
    run_db: tuple[psycopg.Connection, str],
    keys: tuple[rsa.RSAPrivateKey, rsa.RSAPrivateKey, rsa.RSAPrivateKey],
) -> Iterator[Lab]:
    admin, writer = run_db
    service = DurableRunService(PostgresRunUnitOfWork(writer))
    for index, scope in enumerate((SCOPE_A, SCOPE_B, RunScope(ALICE, SPACE_A, RUN_B))):
        service.create(scope, f"ao031-setup-{index}", Workflow.TWO_SPECIALISTS, db_tick(admin) + 60)
    assert admin.execute("SELECT to_regnamespace('ao_r1b_lab') IS NULL").fetchone() == (True,)
    assert admin.execute(
        "SELECT count(*) FROM pg_catalog.pg_roles "
        "WHERE rolname IN ('ao_r1b_owner','ao_r1b_authority')"
    ).fetchone() == (0,)
    credential = secrets.token_urlsafe(32)
    admin.execute("CREATE ROLE ao_r1b_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE")
    try:
        admin.execute(
            sql.SQL(
                "CREATE ROLE ao_r1b_authority LOGIN PASSWORD {} NOSUPERUSER NOCREATEDB NOCREATEROLE"
            ).format(sql.Literal(credential))
        )
        try:
            create_lab_schema(admin)
            try:
                yield Lab(admin, make_conninfo(writer, user=_ROLE, password=credential), keys)
            finally:
                admin.execute("DROP TABLE ao_r1b_lab.admission")
                admin.execute("DROP TABLE ao_r1b_lab.coordination")
                admin.execute("DROP SCHEMA ao_r1b_lab")
                admin.execute(
                    "REVOKE SELECT (principal_id,space_id,run_id,status,revision) "
                    "ON agent_office.run FROM ao_r1b_authority"
                )
                admin.execute(
                    "REVOKE EXECUTE ON FUNCTION agent_office.lock_run_grant(uuid,uuid,text) "
                    "FROM ao_r1b_authority"
                )
                admin.execute("REVOKE USAGE ON SCHEMA agent_office FROM ao_r1b_authority")
        finally:
            admin.execute("DROP ROLE ao_r1b_authority")
    finally:
        admin.execute("DROP ROLE ao_r1b_owner")


def run(authority: DurableAuthority, call: Invocation) -> RunProjection:
    return authority.read(call.proof, call.workload, call.context)


def denied(action: Callable[[], object]) -> None:
    with pytest.raises(DelegationDenied) as caught:
        action()
    assert str(caught.value) == "Delegation denied"
    assert caught.value.__context__ is None


def test_d1_fresh_authority_instance_cannot_replay_committed_read(lab: Lab) -> None:
    """Same signed read succeeds once, even with a fresh verifier and DB session."""
    call = lab.issue()
    result = run(lab.authority(), call)
    assert (result.status, result.revision) == ("queued", 0)
    denied(lambda: run(lab.authority(), call))
    assert len(lab.rows()) == 1


def test_d1_durable_tuple_and_fresh_read(lab: Lab) -> None:
    call = lab.issue()
    value = run(lab.authority(), call)
    assert (value.status, value.revision) == ("queued", 0)
    rows = lab.rows()
    assert len(rows) == 1
    first = rows[0]
    assert first[:17] == (
        call.context.nonce,
        "r1a-identity",
        "r1a-authority",
        1,
        "run.read",
        ALICE.as_text(),
        "gateway-a",
        call.workload_jti,
        call.issued,
        SPACE_A.as_text(),
        RUN_A.as_text(),
        call.context.intent(),
        call.issued,
        call.expires,
        call.expires,
        call.issued,
        min(call.issued + 60, call.expires),
    )
    assert call.issued <= first[17] < first[16]
    assert first[18:] == (call.expires, "admitted")
    assert call.proof not in repr(value) and call.workload not in repr(value)
    assert run(lab.authority(), lab.issue()).status == "queued"
    assert len(lab.rows()) == 2


def test_d2_invalid_proof_or_independent_context_does_not_burn(lab: Lab) -> None:
    call = lab.issue()
    authority = lab.authority()
    other_context = replace(call.context, run=RUN_B.as_text())
    tampered = call.proof[:-1] + ("A" if call.proof[-1] != "A" else "B")
    for invalid in (
        replace(call, proof=tampered),
        replace(call, context=other_context),
        replace(call, context=replace(call.context, nonce=str(uuid4()))),
        replace(call, workload=lab.issue(caller="gateway-b").workload),
        replace(call, proof=call.workload),
    ):
        denied(lambda invalid=invalid: run(authority, invalid))
    space = lab.issue(RequestContext(1, "space.read", SPACE_A.as_text(), None, str(uuid4())))
    denied(lambda: run(authority, space))
    # Invalid credentials must deny before a locked protected membership lookup.
    with ThreadPoolExecutor(max_workers=1) as pool:
        with lab.admin.transaction():
            lab.admin.execute(
                "SELECT 1 FROM agent_office.space_membership WHERE principal_id=%s FOR UPDATE",
                (ALICE.value,),
            )
            future = pool.submit(run, authority, replace(call, proof=tampered))
            denied(lambda: future.result(timeout=3))
    assert lab.rows() == []
    assert run(authority, call).revision == 0


@pytest.mark.parametrize(
    "failure", ["membership", "grant", "absent-grant", "wrong-target", "absent-run"]
)
def test_d3_current_authority_or_exact_run_missing(lab: Lab, failure: str) -> None:
    call = lab.issue()
    admin = lab.admin
    if failure == "membership":
        admin.execute(
            "UPDATE agent_office.space_membership SET status='revoked' WHERE principal_id=%s",
            (ALICE.value,),
        )
    elif failure == "grant":
        admin.execute(
            "UPDATE agent_office.run_grant SET allow_read=false WHERE principal_id=%s",
            (ALICE.value,),
        )
    elif failure == "absent-grant":
        admin.execute("DELETE FROM agent_office.run_grant WHERE principal_id=%s", (ALICE.value,))
    elif failure == "wrong-target":
        call = lab.issue(replace(call.context, space=SPACE_B.as_text()))
    else:
        call = lab.issue(replace(call.context, run=str(uuid4())))
    denied(lambda: run(lab.authority(), call))
    assert lab.rows() == []
    good = lab.issue(
        RequestContext(1, "run.read", SPACE_B.as_text(), RUN_A.as_text(), str(uuid4())),
        actor="actor-b",
    )
    assert run(lab.authority(), good).revision == 0


def test_d4_reissued_divergent_valid_scope_or_workload_same_nonce_global_denial(lab: Lab) -> None:
    original = lab.issue()
    assert run(lab.authority(), original).revision == 0
    other_actor = RequestContext(
        1, "run.read", SPACE_B.as_text(), RUN_A.as_text(), original.context.nonce
    )
    alternatives = (
        original,
        lab.issue(original.context),
        lab.issue(replace(original.context, run=RUN_B.as_text())),
        lab.issue(other_actor, actor="actor-b"),
        lab.issue(original.context, caller="gateway-b"),
    )
    for call in alternatives:
        denied(lambda call=call: run(lab.authority(), call))
    assert len(lab.rows()) == 1
    fresh = lab.issue(replace(other_actor, nonce=str(uuid4())), actor="actor-b")
    assert run(lab.authority(), fresh).revision == 0
    assert len(lab.rows()) == 2


def test_d5_two_distinct_tls_sessions_contend_and_one_admits(lab: Lab) -> None:
    call = lab.issue()
    sync = Barrier(2)

    def attempt() -> bool:
        sync.wait(timeout=5)
        try:
            run(lab.authority(), call)
            return True
        except DelegationDenied:
            return False

    with ThreadPoolExecutor(max_workers=2) as pool:
        with lab.admin.transaction():
            lab.admin.execute("SELECT last_tick FROM ao_r1b_lab.coordination FOR UPDATE")
            futures = [pool.submit(attempt) for _ in range(2)]
            deadline = time.monotonic() + 3
            while time.monotonic() < deadline:
                lab.admin.execute("SELECT pg_stat_clear_snapshot()")
                found = lab.admin.execute(
                    "SELECT count(*) FROM pg_stat_activity "
                    "WHERE application_name=%s AND wait_event_type='Lock'",
                    (_APP,),
                ).fetchone()
                if found == (2,):
                    break
                time.sleep(0.02)
            else:
                pytest.fail("Two actual PostgreSQL lock waits not observed", pytrace=False)
            tls = lab.admin.execute(
                "SELECT count(*) FROM pg_stat_activity a JOIN pg_stat_ssl s USING (pid) "
                "WHERE a.application_name=%s AND s.ssl",
                (_APP,),
            ).fetchone()
            assert tls == (2,)
            assert not any(future.done() for future in futures)
        assert sorted(future.result(timeout=10) for future in futures) == [False, True]
    assert len(lab.rows()) == 1

    def disjoint(call: Invocation) -> int:
        return run(lab.authority(), call).revision

    calls = (lab.issue(), lab.issue())
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert list(pool.map(disjoint, calls)) == [0, 0]
    assert len(lab.rows()) == 3


@pytest.mark.parametrize("revoke", ["membership", "grant"])
def test_d6_revocation_wins_real_authority_lock(lab: Lab, revoke: str) -> None:
    call = lab.issue()
    with ThreadPoolExecutor(max_workers=1) as pool:
        with lab.admin.transaction():
            lab.admin.execute(
                "SELECT 1 FROM agent_office.space_membership WHERE principal_id=%s FOR UPDATE",
                (ALICE.value,),
            )
            if revoke == "membership":
                lab.admin.execute(
                    "UPDATE agent_office.space_membership SET status='revoked' "
                    "WHERE principal_id=%s",
                    (ALICE.value,),
                )
            else:
                lab.admin.execute(
                    "UPDATE agent_office.run_grant SET allow_read=false WHERE principal_id=%s",
                    (ALICE.value,),
                )
            future = pool.submit(run, lab.authority(), call)
            wait_for_run_lock(lab.admin, _APP)
            assert not future.done()
        denied(lambda: future.result(timeout=10))
    assert lab.rows() == []


@pytest.mark.parametrize("revoke", ["membership", "grant"])
def test_d6_admission_wins_current_lock_then_next_nonce_denied(lab: Lab, revoke: str) -> None:
    """Insert waits on owned barrier, then actual authority revoker waits behind it."""
    call = lab.issue()
    admin = lab.admin
    admin.execute(
        "CREATE FUNCTION ao_r1b_lab.pause_insert() RETURNS trigger "
        "LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN "
        "PERFORM pg_advisory_xact_lock(31031); RETURN NEW; END; $$"
    )
    admin.execute(
        "CREATE TRIGGER pause_insert BEFORE INSERT ON ao_r1b_lab.admission "
        "FOR EACH ROW EXECUTE FUNCTION ao_r1b_lab.pause_insert()"
    )
    revoker_conn = make_conninfo(
        lab.connection, user="ao_test_admin", password=os.environ["AO_PG_ADMIN_SECRET"]
    )

    def revoke_now() -> None:
        with psycopg.connect(revoker_conn, application_name="ao_r1b_revoker") as conn:
            conn.execute(
                "SELECT 1 FROM agent_office.space_membership WHERE principal_id=%s FOR UPDATE",
                (ALICE.value,),
            )
            if revoke == "membership":
                conn.execute(
                    "UPDATE agent_office.space_membership SET status='revoked' "
                    "WHERE principal_id=%s",
                    (ALICE.value,),
                )
            else:
                conn.execute(
                    "UPDATE agent_office.run_grant SET allow_read=false WHERE principal_id=%s",
                    (ALICE.value,),
                )

    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            with admin.transaction():
                admin.execute("SELECT pg_advisory_xact_lock(31031)")
                reader = pool.submit(run, lab.authority(), call)
                wait_for_run_lock(admin, _APP)
                revoker = pool.submit(revoke_now)
                wait_for_run_lock(admin, "ao_r1b_revoker")
                assert not reader.done() and not revoker.done()
            assert reader.result(timeout=10).revision == 0
            revoker.result(timeout=10)
        denied(lambda: run(lab.authority(), lab.issue()))
        assert len(lab.rows()) == 1
    finally:
        admin.execute("DROP TRIGGER pause_insert ON ao_r1b_lab.admission")
        admin.execute("DROP FUNCTION ao_r1b_lab.pause_insert()")


def test_d7_expiry_while_waiting_and_durable_clock_rollback(lab: Lab) -> None:
    call = lab.issue(lifetime=3)
    with ThreadPoolExecutor(max_workers=1) as pool:
        with lab.admin.transaction():
            lab.admin.execute(
                "SELECT 1 FROM agent_office.space_membership WHERE principal_id=%s FOR UPDATE",
                (ALICE.value,),
            )
            future = pool.submit(run, lab.authority(), call)
            wait_for_run_lock(lab.admin, _APP)
            until = time.monotonic() + 4
            while db_tick(lab.admin) < call.expires and time.monotonic() < until:
                time.sleep(0.02)
            assert db_tick(lab.admin) >= call.expires
        denied(lambda: future.result(timeout=10))
    assert lab.rows() == []
    assert lab.admin.execute(
        "SELECT last_tick >= %s FROM ao_r1b_lab.coordination", (call.expires,)
    ).fetchone() == (True,)
    lab.admin.execute("UPDATE ao_r1b_lab.coordination SET last_tick=%s", (db_tick(lab.admin) + 20,))
    denied(lambda: run(lab.authority(), lab.issue()))
    assert lab.rows() == []


def test_d8_real_commit_failure_rolls_back_receipt_and_new_authority_retries(lab: Lab) -> None:
    call = lab.issue()
    lab.admin.execute(
        "CREATE FUNCTION ao_r1b_lab.fail_commit() RETURNS trigger LANGUAGE plpgsql "
        "SET search_path=pg_catalog AS $$ BEGIN RAISE EXCEPTION 'synthetic commit failure'; END; $$"
    )
    lab.admin.execute(
        "CREATE CONSTRAINT TRIGGER fail_commit AFTER INSERT ON ao_r1b_lab.admission "
        "DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ao_r1b_lab.fail_commit()"
    )
    try:
        denied(lambda: run(lab.authority(), call))
        assert lab.rows() == []
    finally:
        lab.admin.execute("DROP TRIGGER fail_commit ON ao_r1b_lab.admission")
        lab.admin.execute("DROP FUNCTION ao_r1b_lab.fail_commit()")
    assert run(lab.authority(), call).revision == 0
    assert len(lab.rows()) == 1
    denied(lambda: run(lab.authority(), call))


def test_d9_bounded_no_eviction_and_immutable_rows(lab: Lab) -> None:
    lab.admin.execute("UPDATE ao_r1b_lab.coordination SET capacity=2")
    first, second, third = lab.issue(), lab.issue(), lab.issue()
    assert run(lab.authority(), first).revision == 0
    assert run(lab.authority(), second).revision == 0
    prior = lab.rows()
    denied(lambda: run(lab.authority(), third))
    denied(lambda: run(lab.authority(), first))
    assert lab.rows() == prior
    with psycopg.connect(lab.connection, autocommit=True) as conn:
        for statement in (
            "UPDATE ao_r1b_lab.admission SET disposition='admitted'",
            "DELETE FROM ao_r1b_lab.admission",
            "TRUNCATE ao_r1b_lab.admission",
            "UPDATE ao_r1b_lab.coordination SET capacity=256",
            "UPDATE agent_office.run SET revision=1",
            "SELECT * FROM agent_office.run_grant",
            "SELECT * FROM agent_office.space_membership",
            "SELECT * FROM agent_office.run_receipt",
            "CREATE TABLE ao_r1b_lab.unapproved(id integer)",
        ):
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                conn.execute(sql.SQL(statement))
    assert lab.rows() == prior
    assert lab.admin.execute(
        "SELECT NOT EXISTS (SELECT 1 FROM pg_proc p, "
        "LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a "
        "WHERE p.oid='agent_office.lock_run_grant(uuid,uuid,text)'::regprocedure "
        "AND a.grantee=0 AND a.privilege_type='EXECUTE')"
    ).fetchone() == (True,)


def test_d10_database_error_or_invalid_connection_fails_closed(lab: Lab) -> None:
    call = lab.issue()
    bad = DurableAuthority(
        make_conninfo(lab.connection, sslmode="disable"),
        lab.keys[1].public_key(),
        lab.keys[2].public_key(),
    )
    denied(lambda: run(bad, call))
    lab.admin.execute("REVOKE INSERT ON ao_r1b_lab.admission FROM ao_r1b_authority")
    try:
        denied(lambda: run(lab.authority(), call))
        assert lab.rows() == []
    finally:
        lab.admin.execute("GRANT INSERT ON ao_r1b_lab.admission TO ao_r1b_authority")
    assert run(lab.authority(), call).revision == 0
    assert len(lab.rows()) == 1


_CHILD = """
import json, sys
from cryptography.hazmat.primitives.serialization import load_pem_public_key
from tests.integration.actor_provenance_lab import RequestContext
from tests.integration.durable_actor_provenance_lab import DurableAuthority
try:
    d = json.loads(sys.stdin.buffer.read(32769))
    a = DurableAuthority(d["connection"], load_pem_public_key(d["workload_key"].encode()),
                         load_pem_public_key(d["assertion_key"].encode()))
    c = RequestContext(*d["context"])
    a.read(d["proof"], d["workload"], c)
except Exception:
    sys.exit(1)
print("COMMITTED", flush=True)
"""


def test_d8_child_process_commits_parent_cannot_replay(lab: Lab, tmp_path: Path) -> None:
    call = lab.issue()
    c = call.context

    def public(index: int) -> str:
        return (
            lab.keys[index]
            .public_key()
            .public_bytes(
                serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
            )
            .decode("ascii")
        )

    payload = json.dumps(
        {
            "connection": lab.connection,
            "proof": call.proof,
            "workload": call.workload,
            "context": [c.version, c.operation, c.space, c.run, c.nonce],
            "workload_key": public(1),
            "assertion_key": public(2),
        }
    ).encode()
    assert len(payload) <= 32768
    home = tmp_path / "child-home"
    home.mkdir(mode=0o700)
    result = subprocess.run(
        [sys.executable, "-c", _CHILD],
        input=payload,
        capture_output=True,
        env={
            "PATH": os.environ["PATH"],
            "HOME": str(home),
            "LANG": "C.UTF-8",
            "PYTHONNOUSERSITE": "1",
            "PYTHONDONTWRITEBYTECODE": "1",
            "PYTHONPATH": str(Path(__file__).resolve().parents[2]),
        },
        timeout=10,
        check=False,
    )
    # No credentials, proof or result copied into an error string.
    assert (
        result.returncode == 0 and result.stdout == b"COMMITTED\n" and not result.stderr
    ) is True
    assert len(lab.rows()) == 1
    denied(lambda: run(lab.authority(), call))


def test_d7_expiry_crossed_during_insert_preserves_observation_without_nonce(lab: Lab) -> None:
    """An ordinary late denial is not a DB transaction failure."""
    admin = lab.admin
    admin.execute(
        "CREATE FUNCTION ao_r1b_lab.pause_late_insert() RETURNS trigger "
        "LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN "
        "PERFORM pg_advisory_xact_lock(31032); RETURN NEW; END; $$"
    )
    admin.execute(
        "CREATE TRIGGER pause_late_insert BEFORE INSERT ON ao_r1b_lab.admission "
        "FOR EACH ROW EXECUTE FUNCTION ao_r1b_lab.pause_late_insert()"
    )
    call = lab.issue(lifetime=3)
    try:
        with ThreadPoolExecutor(max_workers=1) as pool:
            with admin.transaction():
                admin.execute("SELECT pg_advisory_xact_lock(31032)")
                future = pool.submit(run, lab.authority(), call)
                wait_for_run_lock(admin, _APP)
                # Confirm the post-authority INSERT barrier, not a different lock.
                assert admin.execute(
                    "SELECT EXISTS (SELECT 1 FROM pg_stat_activity "
                    "WHERE application_name=%s AND wait_event_type='Lock' "
                    "AND wait_event='advisory')",
                    (_APP,),
                ).fetchone() == (True,)
                unless = time.monotonic() + 4
                while db_tick(admin) < call.expires and time.monotonic() < unless:
                    time.sleep(0.02)
                assert db_tick(admin) >= call.expires
            denied(lambda: future.result(timeout=10))
        assert lab.rows() == []
        assert admin.execute(
            "SELECT last_tick >= %s FROM ao_r1b_lab.coordination", (call.expires,)
        ).fetchone() == (True,)
    finally:
        admin.execute("DROP TRIGGER pause_late_insert ON ao_r1b_lab.admission")
        admin.execute("DROP FUNCTION ao_r1b_lab.pause_late_insert()")


def test_d2_invalid_proof_has_no_coordination_write(lab: Lab) -> None:
    call = lab.issue()
    tampered = call.proof[:-1] + ("A" if call.proof[-1] != "A" else "B")
    before = lab.admin.execute("SELECT last_tick FROM ao_r1b_lab.coordination").fetchone()
    denied(lambda: run(lab.authority(), replace(call, proof=tampered)))
    assert lab.admin.execute("SELECT last_tick FROM ao_r1b_lab.coordination").fetchone() == before
    assert lab.rows() == []
    assert run(lab.authority(), call).revision == 0


def test_d2_invalid_proof_never_waits_on_coordination_lock(lab: Lab) -> None:
    call = lab.issue()
    wrong = replace(call, context=replace(call.context, run=RUN_B.as_text()))
    with ThreadPoolExecutor(max_workers=1) as pool:
        with lab.admin.transaction():
            lab.admin.execute("SELECT last_tick FROM ao_r1b_lab.coordination FOR UPDATE")
            future = pool.submit(run, lab.authority(), wrong)
            denied(lambda: future.result(timeout=3))
    assert lab.admin.execute("SELECT last_tick FROM ao_r1b_lab.coordination").fetchone() == (0,)
    assert lab.rows() == []
    assert run(lab.authority(), call).revision == 0


def test_d3_authorized_other_space_cannot_read_absent_target(lab: Lab) -> None:
    # B has active membership and read grant in Space B; Run B exists only in A.
    absent = lab.issue(
        RequestContext(1, "run.read", SPACE_B.as_text(), RUN_B.as_text(), str(uuid4())),
        actor="actor-b",
    )
    denied(lambda: run(lab.authority(), absent))
    assert lab.rows() == []
    # Same Run ID in two Spaces, distinct state. Synthetic setup only.
    lab.admin.execute(
        "UPDATE agent_office.run SET status='canceled', revision=1 "
        "WHERE principal_id=%s AND space_id=%s AND run_id=%s",
        (BOB.value, SPACE_B.value, RUN_A.value),
    )
    actor_a = run(lab.authority(), lab.issue())
    actor_b = run(
        lab.authority(),
        lab.issue(
            RequestContext(1, "run.read", SPACE_B.as_text(), RUN_A.as_text(), str(uuid4())),
            actor="actor-b",
        ),
    )
    assert (actor_a.status, actor_a.revision) == ("queued", 0)
    assert (actor_b.status, actor_b.revision) == ("canceled", 1)
    assert len(lab.rows()) == 2


def test_d7_authentic_expired_or_future_proof_uses_real_db_time(lab: Lab) -> None:
    now = db_tick(lab.admin)
    expired = lab.issue(issued=now - 4, lifetime=2)
    future = lab.issue(issued=now + 10, lifetime=20)
    denied(lambda: run(lab.authority(), expired))
    assert lab.admin.execute(
        "SELECT last_tick >= %s FROM ao_r1b_lab.coordination", (expired.expires,)
    ).fetchone() == (True,)
    denied(lambda: run(lab.authority(), future))
    assert lab.admin.execute(
        "SELECT last_tick < %s FROM ao_r1b_lab.coordination", (future.issued,)
    ).fetchone() == (True,)
    assert lab.rows() == []
    assert run(lab.authority(), lab.issue()).revision == 0
