"""Private AO031 PostgreSQL fixture; initial comparator retains only R1A local replay.

This file is test-only, never imported by production. The initial comparator exists
to execute the behavioral RED against real existing authority, not a production path.
"""

import os
from dataclasses import dataclass, field
from pathlib import Path

import psycopg
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPublicKey
from psycopg.conninfo import conninfo_to_dict

from app.contexts.runs.adapters.postgres_runs import _checked_connection
from tests.integration.actor_provenance_lab import (
    DelegationDenied,
    DelegationVerifier,
    ReplayWindow,
    RequestContext,
    _date,
    _separate_keys,
)

_MAX_TIME = 2**53 - 1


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


def _projection(
    conn: psycopg.Connection, principal: str, context: RequestContext
) -> RunProjection | None:
    if conn.execute(
        "SELECT agent_office.lock_run_grant(%s,%s,'read')", (principal, context.space)
    ).fetchone() != (True,):
        return None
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
class DurableAuthority:
    conninfo: str = field(repr=False)
    workload_key: RSAPublicKey = field(repr=False)
    assertion_key: RSAPublicKey = field(repr=False)
    _replay: ReplayWindow = field(default_factory=ReplayWindow, repr=False)

    def __post_init__(self) -> None:
        _separate_keys(self.workload_key, self.assertion_key)

    def read(self, proof: str, workload: str, expectation: RequestContext) -> RunProjection:
        """RED comparator: existing R1A local check plus actual current Run read."""
        try:
            with _connect(self.conninfo) as conn:
                verifier = DelegationVerifier(
                    self.workload_key, self.assertion_key, lambda: _tick(conn), self._replay
                )
                verified = verifier.verify(proof, workload, expectation)
                if verified.context.operation != "run.read":
                    raise ValueError("Not a Run read")
                with conn.transaction():
                    result = _projection(conn, verified.principal, verified.context)
                if result is not None:
                    return result
        except Exception:
            pass
        raise DelegationDenied() from None
