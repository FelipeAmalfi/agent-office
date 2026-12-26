"""Pre-code acceptance harness: only synthetic data and owned child process barriers."""
import json
import os
import resource
import selectors
import statistics
import subprocess
import sys
import time
from pathlib import Path

# lab import only after isolation checks in entry.py; no provider configured.
from lab import (  # noqa: E402
    Denied, Scope, authority, baseline_warm, claim, connect, counts, graph_warm,
    initialize_scope, inspect_checkpoint, lock_scope, mutate_authority, corrupt_snapshot_for_fixture,
)

HERE = Path(__file__).resolve().parent
RUN = "synthetic-run"
SCOPE_A = Scope("principal-a", "space-a", RUN, 1)
SCOPE_B = Scope("principal-b", "space-b", RUN, 1)
APPROVAL = "approve-v1"
TIMEOUT = 35


def require(condition):
    if not condition:
        raise AssertionError("Acceptance invariant failed")


def wait_line(child):
    deadline=time.monotonic()+TIMEOUT
    data=bytearray()
    with selectors.DefaultSelector() as selector:
        selector.register(child.stdout, selectors.EVENT_READ)
        while len(data)<4096:
            remaining=deadline-time.monotonic()
            if remaining<=0 or not selector.select(remaining):
                raise AssertionError("Worker marker deadline exceeded")
            chunk=os.read(child.stdout.fileno(),4096-len(data))
            if not chunk:
                raise AssertionError("Missing worker marker")
            data.extend(chunk)
            if b"\n" in data:
                line, sep, trailing=data.partition(b"\n")
                if not sep or trailing or len(line)>4000:
                    raise AssertionError("Ambiguous worker marker")
                return json.loads(line)
    raise AssertionError("Oversized worker marker")

def child_start(runtime, scope, fence, operation, *, barrier="none", approval=APPROVAL):
    child = subprocess.Popen(
        [sys.executable, "-I", "-B", str(HERE / "entry.py"), "worker"],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        env=dict(os.environ), bufsize=0,
    )
    try:
        child.stdin.write(json.dumps({
            "runtime": runtime, "scope": scope.as_list(), "fence": fence,
            "operation": operation, "barrier": barrier, "approval": approval,
        }).encode())
        child.stdin.close()
    except Exception:
        child.kill()
        child.wait(timeout=5)
        raise
    return child


def kill_owned(child):
    require(child.poll() is None)
    child.kill()
    require(child.wait(timeout=5) == -9)
    child.stdout.close()


def phase(runtime, scope, fence, operation, *, barrier="none", approval=APPROVAL):
    begin = time.perf_counter()
    child = child_start(runtime, scope, fence, operation, barrier=barrier, approval=approval)
    try:
        result = wait_line(child)
        if barrier != "none":
            require(result == {"kind": "barrier", "phase": barrier, "pid": child.pid})
            return child
        require(child.wait(timeout=5) == 0)
        require(result["kind"] in {"paused", "done", "denied", "error", "empty"})
        require(result["pid"] == child.pid)
        result["wall_ms"] = round((time.perf_counter() - begin) * 1000, 3)
        child.stdout.close()
        return result
    except BaseException:
        if child.poll() is None:
            child.kill()
            child.wait(timeout=5)
        child.stdout.close()
        raise


def run(ctl, runtime):
    with connect(ctl) as controller, connect(runtime) as reader:
        # L1 and L4: identical Run ID under separate scopes must use distinct thread keys.
        require(SCOPE_A.key != SCOPE_B.key)
        initialize_scope(controller, SCOPE_A)
        initialize_scope(controller, SCOPE_B)
        fence = claim(controller, SCOPE_A)
        paused = phase(runtime, SCOPE_A, fence, "start")
        require(paused["kind"] == "paused" and counts(reader, SCOPE_A) == (1, 0, 0))
        require(counts(reader, SCOPE_B) == (0, 0, 0))
        scope_b_fence=claim(controller,SCOPE_B)
        require(phase(runtime, SCOPE_B, scope_b_fence, "inspect")["kind"] == "empty")
        require(phase(runtime, SCOPE_B, scope_b_fence, "recover")["kind"] == "denied")
        require(phase(runtime, Scope("principal-a","space-a",RUN,2),fence,"inspect")["kind"]=="denied")
        require(phase(runtime, Scope("unbound","space-a",RUN,1),fence,"inspect")["kind"]=="denied")
        require(phase(runtime, SCOPE_A, fence, "start")["kind"]=="denied")
        require(phase(runtime, SCOPE_A, fence + 999, "inspect")["kind"] == "denied")
        require(phase(runtime, SCOPE_A, fence, "resume")["kind"] == "denied")
        mutate_authority(controller, SCOPE_A, approved=True)
        require(phase(runtime, SCOPE_A, fence, "resume", approval="wrong-version")["kind"] == "denied")

        # L2/L4: commit synthetic logical effect but kill before the graph node returns.
        crash = phase(runtime, SCOPE_A, fence, "resume", barrier="effect")
        try:
            require(counts(reader, SCOPE_A) == (1, 1, 1))
            # Independent worker must fail before saver access while first holds scope lock.
            require(phase(runtime, SCOPE_A, fence, "recover")["kind"] == "denied")
            require(not lock_scope(controller, SCOPE_A))
        finally:
            kill_owned(crash)
        fresh = claim(controller, SCOPE_A)
        require(fresh > fence)
        require(phase(runtime, SCOPE_A, fence, "recover")["kind"] == "denied")
        recovered = phase(runtime, SCOPE_A, fresh, "recover")
        require(recovered["kind"] == "done" and recovered["pid"] != crash.pid)
        require(counts(reader, SCOPE_A) == (1, 2, 1))
        require(phase(runtime, SCOPE_A, fresh, "inspect")["kind"] == "done")
        require(counts(reader, SCOPE_B) == (0, 0, 0))
        print("PASS L1/L2/L4: scoped checkpoint, owned crash, new process, 2 attempts/1 logical effect", flush=True)

        # L3: an effect in the research transaction commits, but its node state does not.
        pre = Scope("principal-a", "space-a", "pre-checkpoint", 1)
        initialize_scope(controller, pre)
        first = claim(controller, pre)
        before = phase(runtime, pre, first, "start", barrier="research")
        try:
            require(counts(reader, pre) == (1, 0, 0))
            # Checkpoint exists but committed research value is absent before return.
            require(inspect_checkpoint(reader, pre) == "empty")
        finally:
            kill_owned(before)
        after = claim(controller, pre)
        require(phase(runtime, pre, after, "recover")["kind"] == "paused")
        require(counts(reader, pre) == (2, 0, 0))  # replayed physical research
        mutate_authority(controller, pre, approved=True)
        post = phase(runtime, pre, after, "resume", barrier="committed")
        try:
            require(inspect_checkpoint(reader, pre) == "done")
            require(counts(reader, pre) == (2, 1, 1))
        finally:
            kill_owned(post)
        again = claim(controller, pre)
        require(phase(runtime, pre, again, "recover")["kind"] == "done")
        require(phase(runtime, pre, again, "start")["kind"] == "denied")
        require(counts(reader, pre) == (2, 1, 1))
        print("PASS L3: before node checkpoint and lost response after durable completion", flush=True)

        # L5: pause valid, then revoke/cancel/budget/deadline before any effect.
        for name, changes in [
            ("revoked", {"active": False}), ("cancelled", {"cancelled": True}),
            ("budget", {"budget": 0}), ("deadline", {"expired": True}),
        ]:
            scope = Scope("principal-a", "space-a", name, 1)
            initialize_scope(controller, scope)
            grant = claim(controller, scope)
            require(phase(runtime, scope, grant, "start")["kind"] == "paused")
            mutate_authority(controller, scope, approved=True, **changes)
            require(phase(runtime, scope, grant, "resume")["kind"] == "denied")
            require(counts(reader, scope) == (1, 0, 0))
        malformed=Scope("principal-a","space-a","malformed",1)
        initialize_scope(controller,malformed)
        f=claim(controller,malformed)
        require(phase(runtime,malformed,f,"start")["kind"]=="paused")
        mutate_authority(controller,malformed,approved=True)
        corrupt_snapshot_for_fixture(reader,malformed,f)
        require(phase(runtime,malformed,f,"resume")["kind"]=="denied")
        require(counts(reader,malformed)==(1,0,0))
        print("PASS L5: explicit approval, fenced revocation, cancel, budget, deadline", flush=True)

        # L1/L6: runtime role cannot perform DDL or update fixture-owned authority;
        # verify TLS in actual connection and wrong CA/host via connect() tests in lab.
        authority(reader, runtime)
        print("PASS L6: runtime role/verified TLS/negative connection checks", flush=True)

        # Same disposable DB, same scope/policy and logical effect. Warm graph instance
        # and connections reused within each engine; no cold import folded into warm.
        samples = {}
        for name, engine in [("baseline", baseline_warm), ("langgraph", graph_warm)]:
            scopes = [Scope("principal-a", "space-a", f"{name}-warm-{i}", 1) for i in range(3)]
            pairs = []
            for scope in scopes:
                initialize_scope(controller, scope)
                f = claim(controller, scope)
                mutate_authority(controller, scope, approved=True)
                pairs.append((scope, f))
            times = engine(runtime, pairs)
            require(len(times) == 3 and all(counts(reader, scope) == (1, 1, 1) for scope in scopes))
            samples[name] = {"ms": times, "median_ms": statistics.median(times), "range_ms": [min(times), max(times)]}
        print(json.dumps({
            "warm": samples, "cold_first_pause_ms": paused["wall_ms"],
            "cold_recovery_ms": recovered["wall_ms"], "rss_kib": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
            "database_bytes": reader.execute("SELECT pg_database_size(current_database()) AS size").fetchone()["size"],
            "configured_model_calls": 0, "external_effects": 0,
        }), flush=True)
