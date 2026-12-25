"""Run a bounded local synthetic comparison; never invoke real agents/providers."""

import argparse
import concurrent.futures
import json
import statistics
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from probe import APPROVAL, CRASH, RUN_A, RUN_B, Denied, Ledger, isolated


def expect_denied(call):
    try:
        call()
    except Denied:
        return
    raise AssertionError("expected fail-closed denial")


def safeguards(directory):
    ledger = Ledger(directory)
    ledger.create("A", RUN_A)
    ledger.create("B", RUN_B)
    expect_denied(lambda: ledger.snapshot("B", RUN_A))
    expect_denied(lambda: ledger.acquire("B", RUN_A, 0))

    # Concurrent attempts share one synthetic lease; one claimant wins.
    def claim():
        try:
            return ledger.acquire("A", RUN_A, 0)
        except Denied:
            return None

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(lambda _: claim(), range(2)))
    assert sorted(x for x in results if x is not None) == [1]
    expect_denied(lambda: ledger.effect("A", RUN_A, 1, 0))  # unapproved
    ledger.mark("A", RUN_A, 1, 0, "paused")
    expect_denied(lambda: ledger.approve("A", RUN_A, "stale-version"))
    ledger.approve("A", RUN_A, APPROVAL)
    expect_denied(lambda: ledger.acquire("A", RUN_A, 9))  # active lease
    lease = ledger.acquire("A", RUN_A, 11)
    expect_denied(lambda: ledger.effect("A", RUN_A, 1, 11))  # stale fencing
    ledger.cancel("A", RUN_A)
    expect_denied(lambda: ledger.effect("A", RUN_A, lease, 11))
    assert ledger.snapshot("A", RUN_A)["effects"] == 0
    assert ledger.snapshot("B", RUN_B)["research"] == 0
    # Generic process timeout proof, not framework cancellation semantics.
    try:
        subprocess.run(
            [sys.executable, "-c", "import time; time.sleep(5)"],
            timeout=0.15,
            capture_output=True,
            check=True,
        )
    except subprocess.TimeoutExpired:
        pass
    else:
        raise AssertionError("timeout boundary failed")


def test_engine(engine, folder):
    state = Ledger(folder)
    state.create("A", RUN_A)
    state.create("B", RUN_B)
    wall = []
    rss = []
    strategies = []

    def phase(name, tick, expected):
        t = time.perf_counter()
        result = subprocess.run(
            [
                sys.executable,
                str(Path(__file__).with_name("probe.py").resolve()),
                str(folder),
                engine,
                "A",
                RUN_A,
                name,
                str(tick),
            ],
            cwd=folder,
            capture_output=True,
            text=True,
            timeout=90,
            check=False,
        )
        wall.append(round((time.perf_counter() - t) * 1000, 2))
        if result.returncode != expected:
            # Never emit raw framework logs or exception payloads.
            raise RuntimeError(f"{engine}:{name} unexpected exit {result.returncode}")
        if expected == 0:
            output = [
                line
                for line in result.stdout.splitlines()
                if line.startswith("AO106_RESULT ")
            ]
            assert len(output) == 1
            summary = json.loads(output[0].removeprefix("AO106_RESULT "))
            rss.append(summary["rss_kib"])
            strategies.append(summary["strategy"])
            assert summary["status"] == ("paused" if name == "start" else "done")

    phase("start", 0, 0)
    assert state.snapshot("A", RUN_A)["effects"] == 0
    state.approve("A", RUN_A, APPROVAL)
    phase("crash", 1, CRASH)
    assert state.snapshot("A", RUN_A)["effects"] == 1
    expect_denied(lambda: state.acquire("A", RUN_A, 2))
    phase("recover", 12, 0)
    snapshot = state.snapshot("A", RUN_A)
    assert snapshot["status"] == "done"
    assert snapshot["effects"] == 1 and snapshot["attempts"] >= 2
    assert state.snapshot("B", RUN_B)["research"] == 0
    expect_denied(lambda: state.snapshot("B", RUN_A))
    checkpoints = sum(
        p.stat().st_size
        for p in folder.glob("*.sqlite*")
        if not p.name.startswith("ledger")
    )
    return {
        "wall_ms": wall,
        "max_rss_kib_noncrash": max(rss),
        "checkpoint_bytes": checkpoints,
        "research_calls": snapshot["research"],
        "effect_attempts": snapshot["attempts"],
        "logical_effects": snapshot["effects"],
        "recovery_strategy": strategies[-1],
        "native_recovery_error": "No pending feedback found"
        if strategies[-1] == "app_replay_after_pending_consumed"
        else None,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("engine", choices=("baseline", "langgraph", "crewai"))
    parser.add_argument("--repeats", type=int, choices=(1, 3, 5), default=3)
    arg = parser.parse_args()
    if not isolated(require_empty_home=True):
        raise SystemExit(
            "Run under isolated network namespace and scrubbed environment"
        )
    with tempfile.TemporaryDirectory(prefix="ao106-guards-") as temp:
        safeguards(Path(temp))
    samples = []
    for _ in range(arg.repeats):
        with tempfile.TemporaryDirectory(prefix="ao106-runtime-") as temp:
            samples.append(test_engine(arg.engine, Path(temp)))
    print(
        json.dumps(
            {
                "engine": arg.engine,
                "samples": samples,
                "median_cold_total_ms": round(
                    statistics.median(sum(s["wall_ms"]) for s in samples), 2
                ),
                "median_peak_rss_kib_noncrash": statistics.median(
                    s["max_rss_kib_noncrash"] for s in samples
                ),
                "guards": (
                    "PASS (application-owned scope, approval, lease, fencing, "
                    "cancellation, process timeout)"
                ),
                "configured_model_calls": 0,
                "isolated_loopback_only": True,
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Assertions required for evaluation")
    main()
