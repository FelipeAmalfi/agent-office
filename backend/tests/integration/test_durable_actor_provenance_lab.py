"""AO031 private durable read admission: real disposable PostgreSQL TLS only."""

import secrets
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from uuid import uuid4

import jwt
import psycopg
import pytest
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
    db_tick,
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
from tests.integration.durable_actor_provenance_lab import DurableAuthority, create_lab_schema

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
    ) -> Invocation:
        context = context or RequestContext(
            1, "run.read", SPACE_A.as_text(), RUN_A.as_text(), str(uuid4())
        )
        now = db_tick(self.admin)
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


def run(authority: DurableAuthority, call: Invocation):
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
