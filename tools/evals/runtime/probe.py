"""Synthetic-only workflow experiment. Not an application runtime or authorization service."""

import hashlib
import json
import os
import resource
import sqlite3
import stat
import sys
from collections.abc import Mapping
from contextlib import closing, contextmanager
from pathlib import Path
from typing import TypedDict

# Fixed fictitious scope/run IDs; no external or personal data.
RUN_A = "11111111-1111-4111-8111-111111111111"
RUN_B = "22222222-2222-4222-8222-222222222222"
APPROVAL = hashlib.sha256(b"synthetic-research-and-synthesis-v1").hexdigest()
CRASH = 79


class Denied(Exception):
    pass


class Ledger:
    """Tiny experiment-owned ledger; SQLite only for reproducible local proof."""

    def __init__(self, directory: Path):
        self.path = directory / "ledger.sqlite"
        with self.tx() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS runs (
                    scope TEXT NOT NULL, run TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new',
                    approval TEXT, research INTEGER NOT NULL DEFAULT 0,
                    attempts INTEGER NOT NULL DEFAULT 0, lease INTEGER NOT NULL DEFAULT 0,
                    expires INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(scope, run)
                );
                CREATE TABLE IF NOT EXISTS effects (
                    scope TEXT NOT NULL, run TEXT NOT NULL, version TEXT NOT NULL,
                    result TEXT NOT NULL, PRIMARY KEY(scope, run, version)
                );
            """)

    @contextmanager
    def tx(self):
        with closing(sqlite3.connect(self.path, timeout=3, isolation_level=None)) as db:
            db.execute("BEGIN IMMEDIATE")
            try:
                yield db
                db.commit()
            except BaseException:
                db.rollback()
                raise

    def create(self, scope, run):
        with self.tx() as db:
            db.execute("INSERT INTO runs(scope,run) VALUES (?,?)", (scope, run))

    def acquire(self, scope, run, tick):
        with self.tx() as db:
            row = db.execute(
                "SELECT lease,expires,status FROM runs WHERE scope=? AND run=?",
                (scope, run),
            ).fetchone()
            if row is None or row[1] > tick or row[2] in ("cancelled", "done"):
                raise Denied()
            lease = row[0] + 1
            db.execute(
                "UPDATE runs SET lease=?,expires=? WHERE scope=? AND run=?",
                (lease, tick + 10, scope, run),
            )
            return lease

    def release(self, scope, run, lease):
        with self.tx() as db:
            db.execute(
                "UPDATE runs SET expires=0 WHERE scope=? AND run=? AND lease=?",
                (scope, run, lease),
            )

    def approve(self, scope, run, version):
        with self.tx() as db:
            if (
                version != APPROVAL
                or db.execute(
                    "UPDATE runs SET approval=? WHERE scope=? AND run=? AND status='paused'",
                    (version, scope, run),
                ).rowcount
                != 1
            ):
                raise Denied()

    def cancel(self, scope, run):
        with self.tx() as db:
            db.execute(
                "UPDATE runs SET status='cancelled' WHERE scope=? AND run=?",
                (scope, run),
            )

    def mark(self, scope, run, lease, tick, status):
        with self.tx() as db:
            if (
                db.execute(
                    "UPDATE runs SET status=? WHERE scope=? AND run=? AND lease=? AND expires>? "
                    "AND status NOT IN ('cancelled','done')",
                    (status, scope, run, lease, tick),
                ).rowcount
                != 1
            ):
                raise Denied()

    def research(self, scope, run, lease, tick):
        with self.tx() as db:
            if (
                db.execute(
                    "UPDATE runs SET research=research+1 WHERE scope=? AND run=? AND lease=? "
                    "AND expires>? AND status NOT IN ('cancelled','done')",
                    (scope, run, lease, tick),
                ).rowcount
                != 1
            ):
                raise Denied()
        return "synthetic-source-v1"

    def effect(self, scope, run, lease, tick):
        # Same transaction validates authority, fencing and one synthetic effect record.
        with self.tx() as db:
            if (
                db.execute(
                    "UPDATE runs SET attempts=attempts+1 WHERE scope=? AND run=? AND lease=? "
                    "AND expires>? AND approval=? AND status NOT IN ('cancelled','done')",
                    (scope, run, lease, tick, APPROVAL),
                ).rowcount
                != 1
            ):
                raise Denied()
            db.execute(
                "INSERT OR IGNORE INTO effects VALUES (?,?,?,?)",
                (scope, run, APPROVAL, "synthetic-summary-v1"),
            )
        return "synthetic-summary-v1"

    def snapshot(self, scope, run):
        with self.tx() as db:
            row = db.execute(
                "SELECT status,research,attempts,lease FROM runs WHERE scope=? AND run=?",
                (scope, run),
            ).fetchone()
            if row is None:
                raise Denied()
            count = db.execute(
                "SELECT count(*) FROM effects WHERE scope=? AND run=?", (scope, run)
            ).fetchone()[0]
            return dict(
                zip(
                    ("status", "research", "attempts", "lease", "effects"),
                    (*row, count),
                    strict=True,
                )
            )


class State(TypedDict, total=False):
    source: str
    approved: bool
    summary: str


def langgraph_phase(directory, run, phase, research, effect):
    from langgraph.checkpoint.sqlite import SqliteSaver
    from langgraph.graph import END, START, StateGraph
    from langgraph.types import Command, interrupt

    def prepare(_: State):
        return {"source": research()}

    def approval(_: State):
        return {"approved": interrupt("synthetic-review-required") == "approved"}

    def synthesize(state: State):
        if state.get("approved") is not True:
            raise Denied()
        return {"summary": effect()}

    graph = StateGraph(State)
    graph.add_node("research", prepare)
    graph.add_node("approval", approval)
    graph.add_node("synthesis", synthesize)
    graph.add_edge(START, "research")
    graph.add_edge("research", "approval")
    graph.add_edge("approval", "synthesis")
    graph.add_edge("synthesis", END)
    config = {"configurable": {"thread_id": run}}
    with SqliteSaver.from_conn_string(str(directory / "langgraph.sqlite")) as saver:
        compiled = graph.compile(checkpointer=saver)
        if phase == "start":
            result = compiled.invoke({}, config, durability="sync")
            assert "__interrupt__" in result
            return "paused", "native_checkpoint"
        result = compiled.invoke(
            Command(resume="approved") if phase == "crash" else None,
            config,
            durability="sync",
        )
        assert result["summary"] == "synthetic-summary-v1"
        return "done", "native_checkpoint"


def crewai_phase(directory, run, phase, research, effect):
    from crewai.flow import HumanFeedbackPending, human_feedback
    from crewai.flow.flow import Flow, listen, start
    from crewai.flow.persistence import SQLiteFlowPersistence, persist

    class LocalPause:
        def request_feedback(self, context, flow):
            raise HumanFeedbackPending(
                context=context, callback_info={"fixture": "local-only"}
            )

    persistence = SQLiteFlowPersistence(str(directory / "crewai.sqlite"))

    @persist(persistence=persistence)
    class SyntheticFlow(Flow):
        _skip_auto_memory = True

        @start()
        def prepare(self):
            self.state["source"] = research()
            return self.state["source"]

        @listen(prepare)
        @human_feedback(
            message="Synthetic approval", provider=LocalPause(), learn=False
        )
        def approval(self):
            return self.state["source"]

        @listen(approval)
        def synthesize(self, result):
            if result.feedback != "approved":
                raise Denied()
            self.state["summary"] = effect()
            return self.state["summary"]

    # Separate process on every phase; native from_pending first. Recovery
    # after a crash may require app-owned replay if pending record is consumed.
    if phase == "start":
        flow = SyntheticFlow(persistence=persistence)
        result = flow.kickoff(inputs={"id": run})
        assert isinstance(result, HumanFeedbackPending)
        assert result.context.flow_id == run
        return "paused", "native_pending"
    strategy = "native_pending"
    try:
        flow = SyntheticFlow.from_pending(run, persistence=persistence)
    except ValueError as error:
        if phase != "recover" or not str(error).startswith("No pending feedback found"):
            raise
        # Explicit fallback: prior pending context was consumed by resume.
        # The app-owned durable approval remains bound to the same effect/version.
        # Restart the flow and reconstruct pending feedback without another decision.
        strategy = "app_replay_after_pending_consumed"
        flow = SyntheticFlow(persistence=persistence)
        pending = flow.kickoff(inputs={"id": run})
        assert isinstance(pending, HumanFeedbackPending)
        assert pending.context.flow_id == run
        flow = SyntheticFlow.from_pending(run, persistence=persistence)
    result = flow.resume("approved")
    assert (
        result == "synthetic-summary-v1"
        or flow.state.get("summary") == "synthetic-summary-v1"
    )
    return "done", strategy


def baseline_phase(directory, run, phase, research, effect):
    # Small deterministic state machine checkpoint for comparison, separate
    # SQLite DB with commit-before-return; not production PostgreSQL proof.
    with closing(sqlite3.connect(directory / "baseline.sqlite")) as db:
        db.execute(
            "CREATE TABLE IF NOT EXISTS checkpoint (run TEXT PRIMARY KEY, stage TEXT)"
        )
        db.commit()
        if phase == "start":
            research()
            db.execute("INSERT INTO checkpoint VALUES (?, 'paused')", (run,))
            db.commit()
            return "paused", "app_state_machine"
        if db.execute(
            "SELECT stage FROM checkpoint WHERE run=?", (run,)
        ).fetchone() != ("paused",):
            raise Denied()
        effect()
        db.execute("UPDATE checkpoint SET stage='done' WHERE run=?", (run,))
        db.commit()
        return "done", "app_state_machine"


def worker(
    directory: Path, engine: str, scope: str, run: str, phase: str, tick: int
) -> None:
    ledger = Ledger(directory)
    lease = ledger.acquire(scope, run, tick)

    def research():
        return ledger.research(scope, run, lease, tick)

    def effect():
        result = ledger.effect(scope, run, lease, tick)
        if phase == "crash":
            os._exit(
                CRASH
            )  # deliberate owned synthetic child crash immediately after commit
        return result

    engines = {
        "baseline": baseline_phase,
        "langgraph": langgraph_phase,
        "crewai": crewai_phase,
    }
    status, strategy = engines[engine](directory, run, phase, research, effect)
    ledger.mark(scope, run, lease, tick, status)
    ledger.release(scope, run, lease)
    print(
        "AO106_RESULT "
        + json.dumps(
            {
                "status": status,
                "strategy": strategy,
                "rss_kib": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
            }
        )
    )


_REQUIRED_ENV = {
    "PATH": "/usr/bin:/bin",
    "LANG": "C.UTF-8",
    "PYTHONNOUSERSITE": "1",
    "PYTHONDONTWRITEBYTECODE": "1",
    "LANGSMITH_TRACING": "false",
    "LANGCHAIN_TRACING_V2": "false",
    "LANGGRAPH_STRICT_MSGPACK": "true",
    "OTEL_SDK_DISABLED": "true",
    "CREWAI_DISABLE_TELEMETRY": "true",
}


def safe_environment(values: Mapping[str, str], *, require_empty_home: bool) -> bool:
    """Check private, owned real HOME and strict evaluation-only environment."""
    if set(values) != set(_REQUIRED_ENV) | {"HOME"}:
        return False
    if any(values.get(name) != value for name, value in _REQUIRED_ENV.items()):
        return False
    try:
        home = Path(values["HOME"])
        if not home.is_absolute() or home.resolve(strict=True) != home:
            return False
        details = home.lstat()
        if (
            not stat.S_ISDIR(details.st_mode)
            or details.st_uid != os.getuid()
            or stat.S_IMODE(details.st_mode) != 0o700
        ):
            return False
        return not require_empty_home or not any(home.iterdir())
    except (OSError, ValueError, RuntimeError):
        return False


def isolated(*, require_empty_home: bool = False) -> bool:
    # Refuse execution where non-loopback network interfaces are visible.
    try:
        interfaces = {
            line.split(":", 1)[0].strip()
            for line in Path("/proc/net/dev").read_text().splitlines()[2:]
        }
    except OSError:
        return False
    return interfaces == {"lo"} and safe_environment(
        os.environ, require_empty_home=require_empty_home
    )


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Assertions required for evaluation")
    if not isolated():
        raise SystemExit("Network/credential isolation required")
    worker(
        Path(sys.argv[1]),
        sys.argv[2],
        sys.argv[3],
        sys.argv[4],
        sys.argv[5],
        int(sys.argv[6]),
    )
