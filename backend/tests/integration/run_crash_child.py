"""Test-only child for the AO-110 real disposable PostgreSQL crash proof.

No production hooks or arbitrary operations; only canonical synthetic scope,
writer fixture credentials in private stdin, fixed barriers and result checks.
"""

import json
import os
import sys
from collections.abc import Generator
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from threading import Event
from typing import Literal, cast

from psycopg.conninfo import conninfo_to_dict

from app.contexts.runs.adapters.postgres_runs import PostgresRunUnitOfWork
from app.contexts.runs.application.durable_runs import DurableRunService
from app.contexts.runs.application.ports.runs import RunPermission, RunTransaction
from app.contexts.runs.domain.run import (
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
)
from app.shared.kernel.identifiers import PrincipalId, SpaceId

SCOPE = RunScope(
    PrincipalId.parse("11111111-1111-4111-8111-111111111111"),
    SpaceId.parse("33333333-3333-4333-8333-333333333333"),
    RunId.parse("66666666-6666-4666-8666-666666666666"),
)
WORKER = WorkerId.parse("88888888-8888-4888-8888-888888888888")
RESEARCH = Evidence(Task.RESEARCH, EvidenceKind.RESEARCH_FIXTURE)
ANALYSIS = Evidence(Task.ANALYSIS, EvidenceKind.ANALYSIS_FIXTURE)
CREATE_KEY = "ao110-create"
CANCEL_KEY = "ao110-cancel"

Operation = Literal["create", "cancel", "advance"]
Phase = Literal["precommit", "postcommit", "recover"]


def marker(phase: str) -> None:
    print(f"AO110 {phase} {os.getpid()}", flush=True)


def barrier(phase: str) -> None:
    marker(phase)
    # The test parent must SIGKILL this owned Python process; timeout is failure
    # and causes rollback for precommit, never a successful recovery marker.
    Event().wait(12)
    raise RuntimeError("Crash barrier timed out")


@dataclass(frozen=True, slots=True)
class BarrierUnitOfWork:
    real: PostgresRunUnitOfWork = field(repr=False)
    phase: Phase

    @contextmanager
    def transaction(self, scope: RunScope, permission: RunPermission) -> Generator[RunTransaction]:
        with self.real.transaction(scope, permission) as tx:
            yield tx
            if self.phase == "precommit":
                barrier("PRECOMMIT")
        if self.phase == "postcommit":
            barrier("POSTCOMMIT")


def checked_environment() -> bool:
    fixed = {
        "LANG": "C.UTF-8",
        "PYTHONNOUSERSITE": "1",
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONSAFEPATH": "1",
        "PYTHONPATH": str(Path(__file__).resolve().parents[2]),
    }
    if set(os.environ) != {*fixed, "PATH", "HOME"}:
        return False
    if any(os.environ.get(key) != value for key, value in fixed.items()):
        return False
    home = Path(os.environ["HOME"])
    return (
        home.is_absolute()
        and home.resolve() == home
        and home.is_dir()
        and home.stat().st_uid == os.getuid()
        and home.stat().st_mode & 0o777 == 0o700
    )


def read_request() -> tuple[str, Operation, Phase, int, int]:
    if not checked_environment() or len(sys.argv) != 1:
        raise ValueError("Invalid child configuration")
    supplied = sys.stdin.buffer.read(16_385)
    if not 1 <= len(supplied) <= 16_384:
        raise ValueError("Invalid child request")
    data = json.loads(supplied)
    if type(data) is not dict or set(data) != {
        "conninfo",
        "operation",
        "phase",
        "deadline",
        "lease_expiry",
    }:
        raise ValueError("Invalid child request")
    conninfo, operation, phase = data["conninfo"], data["operation"], data["phase"]
    if (
        type(conninfo) is not str
        or not 1 <= len(conninfo) <= 8192
        or type(operation) is not str
        or operation not in ("create", "cancel", "advance")
        or type(phase) is not str
        or phase not in ("precommit", "postcommit", "recover")
        or (operation == "advance" and phase == "precommit")
    ):
        raise ValueError("Invalid child request")
    details = conninfo_to_dict(conninfo)
    # Reject accidental nonfixture credentials/destinations before opening a connection.
    if (
        details.get("host") != "127.0.0.1"
        or details.get("dbname") != "ao_disposable"
        or details.get("user") != "ao_test_writer"
        or details.get("sslmode") != "verify-full"
        or details.get("require_auth") != "scram-sha-256"
    ):
        raise ValueError("Not a disposable writer")
    ca_value = details.get("sslrootcert")
    if type(ca_value) is not str:
        raise ValueError("Invalid fixture CA")
    ca = Path(ca_value)
    if (
        not ca.is_absolute()
        or not ca.is_file()
        or ca.name != "ca.crt"
        or ca.parent.name != "tls"
        or not ca.parent.parent.name.startswith("ao-pg-tls-")
    ):
        raise ValueError("Invalid fixture CA")
    deadline = bounded(data["deadline"], MAX_TIME, 1)
    expiry = bounded(data["lease_expiry"], MAX_TIME)
    if operation == "advance" and not 1 <= expiry <= deadline:
        raise ValueError("Invalid fixture lease")
    if operation != "advance" and expiry != 0:
        raise ValueError("Unexpected fixture lease")
    return conninfo, cast(Operation, operation), cast(Phase, phase), deadline, expiry


def execute() -> int:
    conninfo, operation, phase, deadline, expiry = read_request()
    real = PostgresRunUnitOfWork(conninfo)
    service = DurableRunService(BarrierUnitOfWork(real, phase))
    if phase != "recover":
        if operation == "create":
            service.create(SCOPE, CREATE_KEY, Workflow.TWO_SPECIALISTS, deadline)
        elif operation == "cancel":
            service.cancel(SCOPE, CANCEL_KEY, 2)
        else:
            service.advance(SCOPE, WORKER, 1, 1, RESEARCH)
        # A non-recovery invocation must never return from the barrier.
        raise RuntimeError("Crash command returned unexpectedly")
    if operation == "create":
        expected = Run(SCOPE, Workflow.TWO_SPECIALISTS, deadline)
        result = service.create(SCOPE, CREATE_KEY, Workflow.TWO_SPECIALISTS, deadline)
    elif operation == "cancel":
        expected = Run(
            SCOPE,
            Workflow.TWO_SPECIALISTS,
            deadline,
            RunStatus.CANCELED,
            3,
            1,
            None,
            (RESEARCH,),
        )
        result = service.cancel(SCOPE, CANCEL_KEY, 2)
        try:
            service.advance(SCOPE, WORKER, 1, 3, ANALYSIS)
        except RunConflict:
            pass
        else:
            raise RuntimeError("Late worker was not denied")
    else:
        expected = Run(
            SCOPE,
            Workflow.TWO_SPECIALISTS,
            deadline,
            RunStatus.RUNNING,
            2,
            1,
            Lease(WORKER, 1, expiry),
            (RESEARCH,),
        )
        # No blind retry when an advance result is lost: reconcile read-only.
        result = service.read(SCOPE)
    if result != expected or service.read(SCOPE) != expected:
        raise RuntimeError("Recovery did not yield exact typed state")
    marker("RECOVERED")
    return 0


if __name__ == "__main__":
    try:
        code = execute()
    except Exception:
        # Never print exception context, connection details, or fixture values.
        print("AO110 FAILED", flush=True)
        code = 1
    raise SystemExit(code)
