"""Real disposable TLS runner integration via the existing fixture, not a new DB."""

import time
from collections.abc import Generator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from threading import Barrier

import psycopg
import pytest
from test_postgres import (
    ALICE,
    ANALYSIS,
    RESEARCH,
    SCOPE_A,
    SCOPE_B,
    WORKER,
    WORKER_B,
    db_tick,
)
from test_postgres import connections as connections
from test_postgres import db as db
from test_postgres import run_db as run_db

from app.contexts.runs.adapters.postgres_runs import PostgresRunUnitOfWork
from app.contexts.runs.application.durable_runs import DurableRunService
from app.contexts.runs.application.ports.runs import RunPermission, RunTransaction
from app.contexts.runs.application.run_once import run_once
from app.contexts.runs.application.run_service import RunOperationFailed, RunUnavailable
from app.contexts.runs.domain.run import (
    Evidence,
    Run,
    RunConflict,
    RunScope,
    RunStatus,
    WorkerId,
    Workflow,
)

pytestmark = pytest.mark.postgres


class Fault:
    def __init__(self, service: DurableRunService, phase: str, admin: psycopg.Connection) -> None:
        self.service = service
        self.phase = phase
        self.admin = admin
        self.calls: list[str] = []

    def read(self, scope: RunScope) -> Run:
        self.calls.append("read")
        return self.service.read(scope)

    def claim(self, scope: RunScope, owner: WorkerId, revision: int, duration: int) -> Run:
        self.calls.append("claim")
        return self.service.claim(scope, owner, revision, duration)

    def advance(
        self, scope: RunScope, owner: WorkerId, fence: int, revision: int, evidence: Evidence
    ) -> Run:
        self.calls.append(evidence.task.value)
        result = self.service.advance(scope, owner, fence, revision, evidence)
        if self.phase == evidence.task.value:
            raise RuntimeError("synthetic lost response")
        if evidence == RESEARCH and self.phase == "revoke":
            self.admin.execute(
                "UPDATE agent_office.run_grant SET allow_advance=false WHERE principal_id=%s",
                (ALICE.value,),
            )
        if evidence == RESEARCH and self.phase == "cancel":
            self.service.cancel(scope, "cancel", result.revision)
        return result


class RollbackAdvance:
    def __init__(self, real: PostgresRunUnitOfWork) -> None:
        self.real = real

    @contextmanager
    def transaction(self, scope: RunScope, permission: RunPermission) -> Generator[RunTransaction]:
        with self.real.transaction(scope, permission) as tx:
            yield tx
            if permission is RunPermission.ADVANCE:
                # Actual mutation and CAS within the transaction, then roll back before commit.
                raise RuntimeError("synthetic precommit fault")


def wait_expired(admin: psycopg.Connection, run: Run) -> None:
    assert run.lease is not None
    deadline = time.monotonic() + 6
    while db_tick(admin) < run.lease.expires_at and time.monotonic() < deadline:
        time.sleep(0.025)
    assert db_tick(admin) >= run.lease.expires_at


def test_real_queued_completed_and_scope_isolation(run_db: tuple[psycopg.Connection, str]) -> None:
    admin, conn = run_db
    service = DurableRunService(PostgresRunUnitOfWork(conn))
    for scope in (SCOPE_A, SCOPE_B):
        service.create(scope, "create", Workflow.TWO_SPECIALISTS, db_tick(admin) + 60)
    final = run_once(service, SCOPE_A, WORKER, 20)
    assert final.status is RunStatus.COMPLETED and final.evidence == (RESEARCH, ANALYSIS)
    fresh = DurableRunService(PostgresRunUnitOfWork(conn))
    assert run_once(fresh, SCOPE_A, WORKER_B, 20) == final
    assert fresh.read(SCOPE_B).status is RunStatus.QUEUED
    denied = RunScope(SCOPE_A.principal, SCOPE_B.space, SCOPE_B.run)
    with pytest.raises(RunUnavailable):
        run_once(fresh, denied, WORKER, 20)
    assert fresh.read(SCOPE_B).status is RunStatus.QUEUED


@pytest.mark.parametrize("phase", ["research", "analysis", "precommit"])
def test_real_response_loss_reconciles_only_missing_steps(
    run_db: tuple[psycopg.Connection, str], phase: str
) -> None:
    admin, conn = run_db
    service = DurableRunService(PostgresRunUnitOfWork(conn))
    service.create(SCOPE_A, "create", Workflow.TWO_SPECIALISTS, db_tick(admin) + 60)
    target = (
        DurableRunService(RollbackAdvance(PostgresRunUnitOfWork(conn)))
        if phase == "precommit"
        else service
    )
    fault = Fault(target, phase, admin)
    with pytest.raises(RunOperationFailed):
        run_once(fault, SCOPE_A, WORKER, 4)
    after = service.read(SCOPE_A)
    expected = (
        ()
        if phase == "precommit"
        else (RESEARCH,)
        if phase == "research"
        else (
            RESEARCH,
            ANALYSIS,
        )
    )
    assert after.evidence == expected
    if after.lease is not None:
        wait_expired(admin, after)
    fresh = DurableRunService(PostgresRunUnitOfWork(conn))
    observed = Fault(fresh, "none", admin)
    final = run_once(observed, SCOPE_A, WORKER_B, 20)
    assert final.status is RunStatus.COMPLETED and final.evidence == (RESEARCH, ANALYSIS)
    if phase == "analysis":
        assert observed.calls == ["read"]
    elif phase == "research":
        assert observed.calls == ["read", "claim", "analysis"]
        with pytest.raises(RunConflict):
            fresh.advance(SCOPE_A, WORKER, 1, final.revision, ANALYSIS)
    else:
        assert observed.calls == ["read", "claim", "research", "analysis"]


@pytest.mark.parametrize("phase", ["revoke", "cancel"])
def test_real_authority_change_after_research(
    run_db: tuple[psycopg.Connection, str], phase: str
) -> None:
    admin, conn = run_db
    service = DurableRunService(PostgresRunUnitOfWork(conn))
    service.create(SCOPE_A, "create", Workflow.TWO_SPECIALISTS, db_tick(admin) + 60)
    fault = Fault(service, phase, admin)
    with pytest.raises((RunUnavailable, RunConflict)):
        run_once(fault, SCOPE_A, WORKER, 20)
    assert service.read(SCOPE_A).evidence == (RESEARCH,)
    assert fault.calls == ["read", "claim", "research", "analysis"]


def test_real_concurrent_same_revision_one_runner_wins(
    run_db: tuple[psycopg.Connection, str],
) -> None:
    admin, conn = run_db
    service = DurableRunService(PostgresRunUnitOfWork(conn))
    service.create(SCOPE_A, "create", Workflow.TWO_SPECIALISTS, db_tick(admin) + 60)
    barrier = Barrier(2)

    class Contender(Fault):
        def read(self, scope: RunScope) -> Run:
            current = super().read(scope)
            barrier.wait(timeout=5)
            return current

    def run(owner: WorkerId) -> bool:
        fresh = DurableRunService(PostgresRunUnitOfWork(conn))
        try:
            run_once(Contender(fresh, "none", admin), SCOPE_A, owner, 20)
            return True
        except RunConflict:
            return False

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(run, [WORKER, WORKER_B])) == [False, True]
    final = service.read(SCOPE_A)
    assert final.revision == 3 and final.fence == 1
    assert final.evidence == (RESEARCH, ANALYSIS)


def test_real_deadline_and_active_own_lease_conflict(
    run_db: tuple[psycopg.Connection, str],
) -> None:
    admin, conn = run_db
    service = DurableRunService(PostgresRunUnitOfWork(conn))
    service.create(SCOPE_A, "create", Workflow.TWO_SPECIALISTS, db_tick(admin) + 4)
    state = service.claim(SCOPE_A, WORKER, 0, 20)
    with pytest.raises(RunConflict):
        run_once(service, SCOPE_A, WORKER, 20)
    wait_expired(admin, state)
    with pytest.raises(RunConflict):
        run_once(service, SCOPE_A, WORKER_B, 20)
    assert service.read(SCOPE_A) == state
