#!/usr/bin/env python3
"""Offline semantic checks for engineering handoff/verdict records.

Standard library only; no I/O except reading the named local JSON file.
This is not a full JSON Schema validator, CI checker or merge authorization.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

WEIGHTS = {
    "architecture": 25,
    "spec_contract": 20,
    "security_hitl": 20,
    "tests": 20,
    "maintainability": 10,
    "observability_cost": 5,
}
SPECIALISTS = {"architecture-guardian", "qa", "appsec"}
LATE_STATES = {"READY_FOR_REVIEW", "WAITING_HUMAN", "DONE"}
SHA = re.compile(r"^[0-9a-f]{40}$")


def nonblank(value: Any) -> bool:
    return isinstance(value, str) and bool(value.strip())


def valid_sha(value: Any) -> bool:
    return isinstance(value, str) and SHA.fullmatch(value) is not None


def objects(value: Any, field: str, errors: list[str]) -> list[dict[str, Any]]:
    if not isinstance(value, list) or not all(isinstance(row, dict) for row in value):
        errors.append(f"{field} must be an array of objects")
        return []
    return value


def current_evidence(
    rows: list[dict[str, Any]], head: Any, statuses: set[str]
) -> bool:
    return valid_sha(head) and any(
        isinstance(row.get("status"), str)
        and row["status"] in statuses
        and row.get("head_sha") == head
        and nonblank(row.get("reference"))
        for row in rows
    )


def validate_checks(
    rows: list[dict[str, Any]], head: Any, errors: list[str], *, require_one: bool
) -> None:
    required = [row for row in rows if row.get("required") is True]
    if require_one and not required:
        errors.append("PASS requires at least one applicable required check")
    seen = set()
    for row in rows:
        name = row.get("name")
        if not nonblank(name) or name in seen:
            errors.append("checks must have distinct nonblank names")
        else:
            seen.add(name)
        if row.get("required") is not True and row.get("required") is not False:
            errors.append("check required must be boolean")
        if row.get("required") is True:
            if row.get("status") != "success":
                errors.append(f"required check {name!r} did not succeed")
            if not valid_sha(head) or row.get("head_sha") != head:
                errors.append(f"required check {name!r} has missing or stale head SHA")
            if not nonblank(row.get("reference")):
                errors.append(f"required check {name!r} lacks evidence reference")


def validate_specialist_reviews(
    rows: list[dict[str, Any]], head: Any, errors: list[str]
) -> None:
    roles = [row.get("role") for row in rows]
    if len(roles) != 3 or not all(isinstance(role, str) for role in roles) or set(roles) != SPECIALISTS:
        errors.append("PASS requires exactly Guardian, QA and AppSec review dependencies")
    refs = set()
    for row in rows:
        ref = row.get("reference")
        if not nonblank(ref) or ref in refs:
            errors.append("specialist reviews must have distinct nonblank references")
        else:
            refs.add(ref)
        if not valid_sha(head) or row.get("head_sha") != head:
            errors.append(f"specialist review {row.get('role')!r} has stale head SHA")


def validate_verdict(record: Any) -> list[str]:
    errors: list[str] = []
    if not isinstance(record, dict):
        return ["verdict record must be an object"]
    score = record.get("scores")
    if not isinstance(score, dict) or set(score) != set(WEIGHTS):
        errors.append("scores must have exactly the six rubric dimensions")
    elif any(type(score[k]) is not int or not 0 <= score[k] <= weight
             for k, weight in WEIGHTS.items()):
        errors.append("rubric scores must be integers within their weight")
    else:
        total = record.get("total")
        if type(total) is not int or total != sum(score.values()):
            errors.append("total does not equal the sum of rubric scores")
    verdict = record.get("verdict")
    if verdict not in ("PASS", "REWORK", "BLOCKED"):
        errors.append("invalid verdict")
    checks = objects(record.get("checks"), "checks", errors)
    evidence = objects(record.get("evidence"), "evidence", errors)
    findings = objects(record.get("findings"), "findings", errors)
    specialists = objects(record.get("specialist_review_refs"), "specialist_review_refs", errors)
    head = record.get("head_sha")
    if not valid_sha(head):
        errors.append("head_sha must be a full commit SHA")
    if verdict == "PASS":
        if type(record.get("total")) is not int or record["total"] < 85:
            errors.append("PASS requires total >= 85")
        if any(row.get("severity") in ("high", "critical") and
               row.get("status") == "open" for row in findings):
            errors.append("PASS cannot have open high/critical findings")
        validate_checks(checks, head, errors, require_one=True)
        if not current_evidence(evidence, head, {"pass", "observed"}):
            errors.append("PASS requires applicable passing/observed evidence at the same head SHA")
        validate_specialist_reviews(specialists, head, errors)
    return errors


def validate_handoff(record: Any) -> list[str]:
    if not isinstance(record, dict):
        return ["handoff record must be an object"]
    errors: list[str] = []
    evidence = objects(record.get("evidence"), "evidence", errors)
    status = record.get("status")
    if not isinstance(status, str):
        return errors + ["handoff status must be a string"]
    if status in LATE_STATES:
        head = record.get("head_sha")
        if not valid_sha(head):
            errors.append(f"{status} requires a full head SHA")
        if type(record.get("pr")) is not int or record["pr"] < 1:
            errors.append(f"{status} requires a positive PR number")
        if not nonblank(record.get("diff_ref")):
            errors.append(f"{status} requires a nonblank diff reference")
        allowed = {"pass", "observed", "fail"} if status == "READY_FOR_REVIEW" else {"pass", "observed"}
        if not current_evidence(evidence, head, allowed):
            errors.append(f"{status} requires applicable evidence at the same head SHA")
        if status in {"WAITING_HUMAN", "DONE"} and not nonblank(record.get("verdict_ref")):
            errors.append(f"{status} requires a verdict reference")
        if status == "DONE" and not nonblank(record.get("merge_ref")):
            errors.append("DONE requires a merge evidence reference")
    return errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kind", choices=["handoff", "verdict"])
    parser.add_argument("path", type=Path)
    args = parser.parse_args(argv)
    try:
        document = json.loads(args.path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        print(f"Invalid input: {exc}", file=sys.stderr)
        return 2
    validator = validate_handoff if args.kind == "handoff" else validate_verdict
    errors = validator(document)
    if errors:
        for error in errors:
            print(error, file=sys.stderr)
        return 1
    print("Record semantic checks passed; this is not CI or merge approval.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
