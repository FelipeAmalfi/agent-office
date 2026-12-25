"""One scoped Run command per PostgreSQL transaction; no execution/provider."""

import re
from collections.abc import Generator
from contextlib import contextmanager
from dataclasses import dataclass, field
from ipaddress import ip_address
from os import environ
from pathlib import Path
from typing import Any
from uuid import UUID

import psycopg
from psycopg.conninfo import conninfo_to_dict

from app.application.ports.runs import RunPermission, RunTransaction
from app.application.run_service import RunOperationFailed, RunUnavailable
from app.domain.identifiers import PrincipalId, SpaceId
from app.domain.run import (
    MAX_REVISION,
    MAX_TIME,
    Evidence,
    EvidenceKind,
    Lease,
    Run,
    RunConflict,
    RunId,
    RunScope,
    RunStatus,
    Task,
    WorkerId,
    Workflow,
    bounded,
    copy_run,
    copy_scope,
)

_SELECT = """SELECT principal_id,space_id,run_id,workflow,deadline,status,
 revision,fence,evidence_count,lease_owner,lease_expires_at,last_tick
 FROM agent_office.run WHERE principal_id=%s AND space_id=%s AND run_id=%s FOR UPDATE"""
_TICK = "SELECT floor(extract(epoch FROM clock_timestamp()))::bigint"
_INSERT = """
WITH tick AS MATERIALIZED (SELECT floor(extract(epoch FROM clock_timestamp()))::bigint AS n)
INSERT INTO agent_office.run
(principal_id,space_id,run_id,workflow,deadline,status,revision,fence,evidence_count,
 lease_owner,lease_expires_at,last_tick)
SELECT %s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,tick.n FROM tick
WHERE tick.n >= %s AND tick.n < %s
ON CONFLICT DO NOTHING
RETURNING principal_id,space_id,run_id,workflow,deadline,status,revision,fence,
 evidence_count,lease_owner,lease_expires_at,last_tick
"""
_UPDATE = """
WITH tick AS MATERIALIZED (SELECT floor(extract(epoch FROM clock_timestamp()))::bigint AS n)
UPDATE agent_office.run AS r
SET status=%s,revision=%s,fence=%s,evidence_count=%s,lease_owner=%s,lease_expires_at=%s,
 last_tick=tick.n
FROM tick
WHERE r.principal_id=%s AND r.space_id=%s AND r.run_id=%s
 AND r.revision=%s AND r.fence=%s AND r.status=%s
 AND r.lease_owner IS NOT DISTINCT FROM CAST(%s AS uuid)
 AND r.lease_expires_at IS NOT DISTINCT FROM CAST(%s AS bigint)
 AND tick.n >= r.last_tick AND tick.n >= %s
 AND (
    (%s='claim' AND r.status IN ('queued','running') AND tick.n < r.deadline
       AND (r.lease_expires_at IS NULL OR tick.n >= r.lease_expires_at)
       AND tick.n < CAST(%s AS bigint))
 OR (%s='advance' AND r.status='running' AND tick.n < r.deadline AND tick.n < r.lease_expires_at)
 OR (%s='cancel' AND r.status IN ('queued','running'))
 )
RETURNING r.principal_id,r.space_id,r.run_id,r.workflow,r.deadline,r.status,
 r.revision,r.fence,r.evidence_count,r.lease_owner,r.lease_expires_at,r.last_tick
"""
_RECEIPT = """
SELECT principal_id,space_id,run_id,workflow,deadline,status,revision,fence,evidence_count,
 NULL::uuid,NULL::bigint,0::bigint,intent
FROM agent_office.run_receipt
WHERE principal_id=%s AND space_id=%s AND operation=%s AND idempotency_key=%s
"""
_SAVE_RECEIPT = """
INSERT INTO agent_office.run_receipt
(principal_id,space_id,run_id,operation,idempotency_key,intent,workflow,deadline,status,
 revision,fence,evidence_count)
VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
"""
_EVIDENCE = (
    Evidence(Task.RESEARCH, EvidenceKind.RESEARCH_FIXTURE),
    Evidence(Task.ANALYSIS, EvidenceKind.ANALYSIS_FIXTURE),
)


def _checked_connection(conninfo: str) -> bool:
    """Require explicitly configured TLS/SCRAM, no passfile or ambient redirects."""
    try:
        if type(conninfo) is not str or not 1 <= len(conninfo) <= 8192:
            return False
        raw = conninfo_to_dict(conninfo)
        data = {key: value for key, value in raw.items() if isinstance(value, str)}
        if len(raw) != len(data):
            return False
        required = {
            "host",
            "port",
            "dbname",
            "user",
            "password",
            "sslmode",
            "sslrootcert",
            "gssencmode",
            "sslcertmode",
            "require_auth",
            "passfile",
        }
        if set(data) not in (required, required | {"connect_timeout"}):
            return False
        host = data["host"]
        if "%" in host:
            return False
        try:
            ip_address(host)
        except ValueError:
            if not re.fullmatch(r"[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?", host):
                return False
            if any(
                not x or len(x) > 63 or x.startswith("-") or x.endswith("-")
                for x in host.split(".")
            ):
                return False
        port = data["port"]
        ca = Path(data["sslrootcert"])
        return (
            data["sslmode"] == "verify-full"
            and data["gssencmode"] == "disable"
            and data["sslcertmode"] == "disable"
            and data["require_auth"] == "scram-sha-256"
            and data["passfile"] == "/dev/null"
            and ca.is_absolute()
            and ca.is_file()
            and re.fullmatch(r"[0-9]{1,5}", port) is not None
            and 1 <= int(port) <= 65535
            and all(
                re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,62}", data[k]) for k in ("user", "dbname")
            )
            and 1 <= len(data["password"]) <= 1024
            and all(32 <= ord(c) <= 126 for c in data["password"])
        )
    except (psycopg.Error, ValueError, TypeError, OSError, KeyError):
        return False


def _scope_values(scope: RunScope) -> tuple[UUID, UUID, UUID]:
    return scope.principal.value, scope.space.value, scope.run.value


def _snapshot(row: tuple[Any, ...], scope: RunScope) -> tuple[Run, int]:
    if len(row) != 12:
        raise RunOperationFailed()
    (
        principal,
        space,
        rid,
        workflow,
        deadline,
        status,
        revision,
        fence,
        count,
        owner,
        expiry,
        tick,
    ) = row
    result_scope = RunScope(PrincipalId(principal), SpaceId(space), RunId(rid))
    if result_scope != scope:
        raise RunOperationFailed()
    bounded(count, 2)
    bounded(tick, MAX_TIME)
    if (owner is None) != (expiry is None):
        raise RunOperationFailed()
    lease = None if owner is None else Lease(WorkerId(owner), fence, expiry)
    result = Run(
        result_scope,
        Workflow(workflow),
        deadline,
        RunStatus(status),
        revision,
        fence,
        lease,
        _EVIDENCE[:count],
    )
    return result, tick


def _state_values(run: Run) -> tuple[object, ...]:
    return (
        run.status.value,
        run.revision,
        run.fence,
        len(run.evidence),
        None if run.lease is None else run.lease.owner.value,
        None if run.lease is None else run.lease.expires_at,
    )


@dataclass(slots=True)
class _BoundTransaction:
    """Internal, one command, already-locked authority and never detached."""

    connection: psycopg.Connection = field(repr=False)
    scope: RunScope = field(repr=False)
    permission: RunPermission
    active: bool = True
    sampled: int = 0
    current: Run | None = field(default=None, repr=False)
    last_tick: int = 0

    def _check(self, scope: RunScope, operation: RunPermission | None = None) -> None:
        if not self.active or copy_scope(scope) != self.scope:
            raise RunUnavailable()
        if operation is not None and self.permission is not operation:
            raise RunUnavailable()

    def allows(self, scope: RunScope, permission: RunPermission) -> bool:
        self._check(scope)
        return permission is RunPermission.READ or permission is self.permission

    def now(self) -> int:
        self._check(self.scope)
        row = self.connection.execute(_TICK).fetchone()
        if row is None:
            raise RunOperationFailed()
        tick = bounded(row[0], MAX_TIME)
        if tick < max(self.sampled, self.last_tick):
            raise RunConflict()
        self.sampled = tick
        return tick

    def read(self, scope: RunScope) -> Run | None:
        self._check(scope)
        row = self.connection.execute(_SELECT, _scope_values(scope)).fetchone()
        if row is None:
            self.current = None
            return None
        self.current, self.last_tick = _snapshot(row, scope)
        return copy_run(self.current)

    def replay(
        self, scope: RunScope, operation: RunPermission, key: str, intent: str
    ) -> Run | None:
        self._check(scope, operation)
        if operation is not RunPermission.CREATE and operation is not RunPermission.CANCEL:
            raise RunUnavailable()
        row = self.connection.execute(
            _RECEIPT, (scope.principal.value, scope.space.value, operation.value, key)
        ).fetchone()
        if row is None:
            return None
        if row[2] != scope.run.value or row[-1] != intent:
            raise RunConflict()
        return _snapshot(row[:-1], scope)[0]

    def _save_receipt(self, run: Run, operation: RunPermission, key: str, intent: str) -> None:
        self._check(run.scope, operation)
        self.connection.execute(
            _SAVE_RECEIPT,
            (
                *_scope_values(run.scope),
                operation.value,
                key,
                intent,
                run.workflow.value,
                run.deadline,
                run.status.value,
                run.revision,
                run.fence,
                len(run.evidence),
            ),
        )

    def create_once(self, scope: RunScope, key: str, intent: str, candidate: Run) -> Run:
        self._check(scope, RunPermission.CREATE)
        candidate = copy_run(candidate)
        if candidate.scope != scope or candidate.status is not RunStatus.QUEUED:
            raise RunOperationFailed()
        row = self.connection.execute(
            _INSERT,
            (
                *_scope_values(scope),
                candidate.workflow.value,
                candidate.deadline,
                *_state_values(candidate),
                self.sampled,
                candidate.deadline,
            ),
        ).fetchone()
        if row is None:
            raise RunConflict()
        created, _ = _snapshot(row, scope)
        if created != candidate:
            raise RunOperationFailed()
        self._save_receipt(created, RunPermission.CREATE, key, intent)
        return created

    def _update(self, scope: RunScope, revision: int, candidate: Run) -> Run | None:
        self._check(scope)
        candidate = copy_run(candidate)
        current = self.current
        bounded(revision, MAX_REVISION)
        if current is None or current.revision != revision:
            raise RunConflict()
        if (
            candidate.scope != scope
            or candidate.deadline != current.deadline
            or candidate.workflow is not current.workflow
            or candidate.revision != revision + 1
        ):
            raise RunOperationFailed()
        old_lease = current.lease
        new_lease = candidate.lease
        op = self.permission.value
        row = self.connection.execute(
            _UPDATE,
            (
                *_state_values(candidate),
                *_scope_values(scope),
                revision,
                current.fence,
                current.status.value,
                None if old_lease is None else old_lease.owner.value,
                None if old_lease is None else old_lease.expires_at,
                self.sampled,
                op,
                None if new_lease is None else new_lease.expires_at,
                op,
                op,
            ),
        ).fetchone()
        if row is None:
            return None
        result, _ = _snapshot(row, scope)
        if result != candidate:
            raise RunOperationFailed()
        return result

    def cas(self, scope: RunScope, revision: int, candidate: Run) -> bool:
        if (
            self.permission is not RunPermission.CLAIM
            and self.permission is not RunPermission.ADVANCE
        ):
            raise RunUnavailable()
        return self._update(scope, revision, candidate) is not None

    def cancel_once(
        self, scope: RunScope, key: str, intent: str, revision: int, candidate: Run
    ) -> Run:
        self._check(scope, RunPermission.CANCEL)
        result = self._update(scope, revision, candidate)
        if result is None:
            raise RunConflict()
        self._save_receipt(result, RunPermission.CANCEL, key, intent)
        return result


@dataclass(frozen=True, slots=True)
class PostgresRunUnitOfWork:
    """Trusted composition configuration only; no implicit env/provider/HTTP."""

    conninfo: str = field(repr=False)

    @contextmanager
    def transaction(self, scope: RunScope, permission: RunPermission) -> Generator[RunTransaction]:
        if any(key.startswith("PG") for key in environ) or not _checked_connection(self.conninfo):
            raise RunOperationFailed()
        try:
            scope = copy_scope(scope)
            if not any(permission is p for p in RunPermission):
                raise RunUnavailable()
            with (
                psycopg.connect(
                    self.conninfo,
                    autocommit=True,
                    connect_timeout=3,
                    application_name="ao_run_uow",
                    options=(
                        "-c statement_timeout=6000 -c lock_timeout=4500 -c search_path=pg_catalog"
                    ),
                ) as connection,
                connection.transaction(),
            ):
                connection.execute("SET TRANSACTION ISOLATION LEVEL READ COMMITTED, READ WRITE")
                grant = connection.execute(
                    "SELECT agent_office.lock_run_grant(%s,%s,%s)",
                    (scope.principal.value, scope.space.value, permission.value),
                ).fetchone()
                if grant != (True,):
                    raise RunUnavailable()
                tx = _BoundTransaction(connection, scope, permission)
                try:
                    yield tx
                finally:
                    tx.active = False
            return
        except (RunUnavailable, RunConflict, RunOperationFailed):
            raise
        except Exception:
            pass
        raise RunOperationFailed() from None
