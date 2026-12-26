"""Private AO031 durable admission proof against disposable real PostgreSQL.

Test-only: never imported by production; no service or production authorization.
"""

import os
from dataclasses import dataclass, field
from pathlib import Path

import psycopg
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPublicKey
from psycopg.conninfo import conninfo_to_dict

from app.contexts.runs.adapters.postgres_runs import _checked_connection
from tests.integration.actor_provenance_lab import (
    ASSERTION,
    WORKLOAD,
    DelegationDenied,
    DelegationReceipt,
    RequestContext,
    _copy_context,
    _date,
    _separate_keys,
    _signed_claims,
    _source,
    _verified_receipt,
    _VerifiedSource,
)


def create_lab_schema(admin: psycopg.Connection) -> None:
    """Disposable schema/role only; called by the existing PG TLS fixture."""
    with admin.transaction():
        admin.execute("CREATE SCHEMA ao_r1b_lab AUTHORIZATION ao_r1b_owner")
        admin.execute("SET LOCAL ROLE ao_r1b_owner")
        admin.execute(
            """CREATE TABLE ao_r1b_lab.coordination (
                singleton boolean PRIMARY KEY CHECK (singleton),
                capacity integer NOT NULL CHECK (capacity BETWEEN 1 AND 256),
                last_tick bigint NOT NULL CHECK (last_tick BETWEEN 0 AND 9007199254740991)
            )"""
        )
        admin.execute("INSERT INTO ao_r1b_lab.coordination VALUES (true,256,0)")
        admin.execute(
            """CREATE TABLE ao_r1b_lab.admission (
                nonce uuid PRIMARY KEY,
                issuer text NOT NULL CHECK (issuer='r1a-identity'),
                audience text NOT NULL CHECK (audience='r1a-authority'),
                version integer NOT NULL CHECK (version=1),
                operation text NOT NULL CHECK (operation='run.read'),
                principal_id uuid NOT NULL,
                workload text NOT NULL CHECK (workload IN ('gateway-a','gateway-b')),
                workload_jti uuid NOT NULL,
                workload_iat bigint NOT NULL,
                space_id uuid NOT NULL,
                run_id uuid NOT NULL,
                intent text NOT NULL CHECK (intent ~ '^[0-9a-f]{64}$'),
                source_iat bigint NOT NULL,
                source_exp bigint NOT NULL,
                workload_exp bigint NOT NULL,
                proof_iat bigint NOT NULL,
                proof_exp bigint NOT NULL,
                observed bigint NOT NULL,
                retain_until bigint NOT NULL,
                disposition text NOT NULL CHECK (disposition='admitted'),
                CHECK (source_iat BETWEEN 0 AND 9007199254740991
                    AND workload_iat BETWEEN 0 AND 9007199254740991
                    AND source_iat <= proof_iat AND workload_iat <= proof_iat
                    AND proof_iat <= observed AND observed < proof_exp
                    AND source_exp <= source_iat+300 AND workload_exp <= workload_iat+300
                    AND proof_exp=LEAST(proof_iat+60,source_exp,workload_exp)
                    AND retain_until=GREATEST(source_exp,workload_exp)
                    AND retain_until<=9007199254740991)
            )"""
        )
        admin.execute("REVOKE ALL ON SCHEMA ao_r1b_lab FROM PUBLIC")
        admin.execute("REVOKE ALL ON ALL TABLES IN SCHEMA ao_r1b_lab FROM PUBLIC")
        admin.execute("GRANT USAGE ON SCHEMA ao_r1b_lab TO ao_r1b_authority")
        admin.execute("GRANT SELECT ON ao_r1b_lab.coordination TO ao_r1b_authority")
        admin.execute("GRANT UPDATE (last_tick) ON ao_r1b_lab.coordination TO ao_r1b_authority")
        admin.execute("GRANT SELECT (nonce), INSERT ON ao_r1b_lab.admission TO ao_r1b_authority")
        admin.execute("RESET ROLE")
        admin.execute("GRANT USAGE ON SCHEMA agent_office TO ao_r1b_authority")
        admin.execute(
            "GRANT SELECT (principal_id,space_id,run_id,status,revision) "
            "ON agent_office.run TO ao_r1b_authority"
        )
        admin.execute(
            "GRANT EXECUTE ON FUNCTION agent_office.lock_run_grant(uuid,uuid,text) "
            "TO ao_r1b_authority"
        )


@dataclass(frozen=True, slots=True)
class RunProjection:
    status: str
    revision: int


def _connect(conninfo: str) -> psycopg.Connection:
    if any(key.startswith("PG") for key in os.environ) or not _checked_connection(conninfo):
        raise ValueError("Fixture profile denied")
    values = conninfo_to_dict(conninfo)
    ca_value = values.get("sslrootcert")
    if type(ca_value) is not str:
        raise ValueError("Fixture profile denied")
    ca = Path(ca_value)
    if (
        values.get("host") != "127.0.0.1"
        or values.get("dbname") != "ao_disposable"
        or values.get("user") != "ao_r1b_authority"
        or ca.name != "ca.crt"
        or ca.parent.name != "tls"
        or not ca.parent.parent.name.startswith("ao-pg-tls-")
    ):
        raise ValueError("Fixture profile denied")
    conn = psycopg.connect(
        conninfo,
        autocommit=True,
        connect_timeout=3,
        application_name="ao_r1b_read",
        options="-c statement_timeout=7000 -c lock_timeout=5000 -c search_path=pg_catalog",
    )
    try:
        if conn.info.server_version // 10000 != 17 or conn.execute(
            "SELECT ssl AND current_user='ao_r1b_authority' "
            "FROM pg_stat_ssl WHERE pid=pg_backend_pid()"
        ).fetchone() != (True,):
            raise ValueError("Fixture session denied")
        return conn
    except Exception:
        conn.close()
        raise


def _tick(conn: psycopg.Connection) -> int:
    result = conn.execute("SELECT floor(extract(epoch FROM clock_timestamp()))::bigint").fetchone()
    if result is None:
        raise ValueError("Missing DB clock")
    return _date(result[0])


def _read_projection(
    conn: psycopg.Connection, principal: str, context: RequestContext
) -> RunProjection | None:
    row = conn.execute(
        "SELECT status,revision FROM agent_office.run "
        "WHERE principal_id=%s AND space_id=%s AND run_id=%s",
        (principal, context.space, context.run),
    ).fetchone()
    if row is None:
        return None
    status, revision = row
    if type(status) is not str or status not in (
        "queued",
        "running",
        "completed",
        "failed",
        "canceled",
    ):
        return None
    if type(revision) is not int or not 0 <= revision <= 2**31 - 1:
        return None
    return RunProjection(status, revision)


@dataclass(frozen=True, slots=True)
class _VerifiedRead:
    """Private output of signed validation; not accepted at the read entrypoint."""

    receipt: DelegationReceipt = field(repr=False)
    caller: _VerifiedSource = field(repr=False)
    source_iat: int
    proof_iat: int


def _verify(
    proof: str,
    workload: str,
    expectation: RequestContext,
    now: int,
    workload_key: RSAPublicKey,
    assertion_key: RSAPublicKey,
) -> _VerifiedRead:
    context = _copy_context(expectation)
    if context.operation != "run.read":
        raise ValueError("Not a Run read")
    caller = _source(workload, workload_key, WORKLOAD, now)
    claims = _signed_claims(proof, assertion_key, ASSERTION)
    receipt = _verified_receipt(claims, caller, context, now)
    return _VerifiedRead(receipt, caller, _date(claims["source_iat"]), _date(claims["iat"]))


def _observe_locked(conn: psycopg.Connection, minimum: int = 0) -> tuple[int, int] | None:
    # Only admission uses this singleton. The existing authority revoker never
    # needs it, so there is no reverse edge from membership/grant to this lock.
    row = conn.execute(
        "SELECT capacity,last_tick FROM ao_r1b_lab.coordination WHERE singleton FOR UPDATE"
    ).fetchone()
    if row is None:
        return None
    capacity, previous = row
    if type(capacity) is not int or not 1 <= capacity <= 256:
        return None
    now = _tick(conn)  # after the lock, not the transaction's start time
    if now < max(_date(previous), minimum):
        return None
    ack = conn.execute(
        "UPDATE ao_r1b_lab.coordination SET last_tick=%s WHERE singleton RETURNING last_tick",
        (now,),
    ).fetchone()
    if ack != (now,):
        raise ValueError("Observation unavailable")
    return now, capacity


def _live(verified: _VerifiedRead, observed: int) -> bool:
    return verified.proof_iat <= observed < verified.receipt.expires_at


def _new_nonce(conn: psycopg.Connection, nonce: str, capacity: int) -> bool:
    # The singleton is already locked. Count and insert share that lock; no
    # pruning or live eviction occurs in this bounded synthetic lab.
    if (
        conn.execute("SELECT nonce FROM ao_r1b_lab.admission WHERE nonce=%s", (nonce,)).fetchone()
        is not None
    ):
        return False
    count = conn.execute("SELECT count(nonce) FROM ao_r1b_lab.admission").fetchone()
    return count is not None and type(count[0]) is int and 0 <= count[0] < capacity


def _insert_admission(conn: psycopg.Connection, value: _VerifiedRead, observed: int) -> None:
    receipt = value.receipt
    context = receipt.context
    ack = conn.execute(
        "INSERT INTO ao_r1b_lab.admission "
        "(nonce,issuer,audience,version,operation,principal_id,workload,workload_jti,workload_iat,"
        "space_id,run_id,intent,source_iat,source_exp,workload_exp,proof_iat,proof_exp,"
        "observed,retain_until,disposition) VALUES "
        "(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,'admitted') "
        "RETURNING nonce::text",
        (
            context.nonce,
            ASSERTION.issuer,
            ASSERTION.audience,
            context.version,
            context.operation,
            receipt.principal,
            value.caller.subject,
            value.caller.jti,
            value.caller.issued,
            context.space,
            context.run,
            receipt.intent,
            value.source_iat,
            receipt.source_expires_at,
            receipt.workload_expires_at,
            value.proof_iat,
            receipt.expires_at,
            observed,
            max(receipt.source_expires_at, receipt.workload_expires_at),
        ),
    ).fetchone()
    if ack != (context.nonce,):
        raise ValueError("Admission unavailable")


def _admit(conn: psycopg.Connection, value: _VerifiedRead, initial: int) -> RunProjection | None:
    receipt = value.receipt
    context = receipt.context
    first = _observe_locked(conn, initial)
    if first is None or not _live(value, first[0]):
        return None
    if not _new_nonce(conn, context.nonce, first[1]):
        return None
    # Current membership / grant lock, same order as the actual authority.
    grant = conn.execute(
        "SELECT agent_office.lock_run_grant(%s,%s,'read')",
        (receipt.principal, context.space),
    ).fetchone()
    second = _observe_locked(conn, first[0])
    # Persist high-water for ordinary denied/expired attempts, without nonce.
    if second is None or not _live(value, second[0]) or grant != (True,):
        return None
    projection = _read_projection(conn, receipt.principal, context)
    third = _observe_locked(conn, second[0])
    if projection is None or third is None or not _live(value, third[0]):
        return None
    _insert_admission(conn, value, third[0])
    # Reject/roll back if the insertion itself crossed the deadline.
    last = _observe_locked(conn, third[0])
    if last is None or not _live(value, last[0]):
        raise ValueError("Admission deadline crossed")
    return projection


@dataclass(frozen=True, slots=True)
class DurableAuthority:
    conninfo: str = field(repr=False)
    workload_key: RSAPublicKey = field(repr=False)
    assertion_key: RSAPublicKey = field(repr=False)

    def __post_init__(self) -> None:
        _separate_keys(self.workload_key, self.assertion_key)

    def read(self, proof: str, workload: str, expectation: RequestContext) -> RunProjection:
        """Test-only scoped read; no partially validated receipt is accepted."""
        try:
            with _connect(self.conninfo) as conn:
                # Record trusted DB time before crypto, even if the signed proof
                # is rejected. No protected data access or nonce consumption.
                with conn.transaction():
                    conn.execute("SET TRANSACTION ISOLATION LEVEL READ COMMITTED, READ WRITE")
                    observed = _observe_locked(conn)
                if observed is None:
                    raise ValueError("Admission unavailable")
                verified = _verify(
                    proof,
                    workload,
                    expectation,
                    observed[0],
                    self.workload_key,
                    self.assertion_key,
                )
                # No crypto or external effects while any authority lock is held.
                with conn.transaction():
                    conn.execute("SET TRANSACTION ISOLATION LEVEL READ COMMITTED, READ WRITE")
                    result = _admit(conn, verified, observed[0])
                # Commit must succeed before any scoped result is returned.
                if result is not None:
                    return result
        except Exception:
            pass
        raise DelegationDenied() from None
