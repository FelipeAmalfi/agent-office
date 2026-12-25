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
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP, localcontext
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
CENT = Decimal("0.01")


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


def numeric_decimal(value: Any, maximum: int) -> Decimal | None:
    """Accept a JSON number with at most two fractional decimal places."""
    if isinstance(value, bool) or not isinstance(value, (int, float, Decimal)):
        return None
    try:
        number = Decimal(str(value))
        if not number.is_finite() or not Decimal(0) <= number <= Decimal(maximum):
            return None
        # Exact decimal equality, no float tolerance. Trailing zeroes are harmless.
        if number != number.quantize(CENT):
            return None
        return number
    except (InvalidOperation, ValueError):
        return None


def weighted_total(record: dict[str, Any], errors: list[str]) -> Decimal | None:
    """Weighted contribution sum, normalized only when a justified N/A removes weight."""
    score = record.get("scores")
    excluded = record.get("not_applicable")
    if not isinstance(score, dict) or set(score) != set(WEIGHTS):
        errors.append("scores must have exactly the six rubric dimensions")
        return None
    if not isinstance(excluded, dict) or not set(excluded).issubset(WEIGHTS):
        errors.append("not_applicable must map excluded rubric dimensions to justifications")
        return None
    excluded_fields = {name for name, points in score.items() if points is None}
    if set(excluded) != excluded_fields or not all(nonblank(reason) for reason in excluded.values()):
        errors.append("null scores require exactly matching nonblank N/A justifications")
        return None
    applicable_weight = sum(weight for name, weight in WEIGHTS.items() if name not in excluded_fields)
    if not applicable_weight:
        errors.append("at least one rubric dimension must be applicable")
        return None
    contributions: list[Decimal] = []
    for name, weight in WEIGHTS.items():
        if name in excluded_fields:
            continue
        points = numeric_decimal(score[name], weight)
        if points is None:
            errors.append(f"invalid decimal score in {name}: use 0..{weight}, at most two decimal places")
        else:
            contributions.append(points)
    if len(contributions) != len(WEIGHTS) - len(excluded_fields):
        return None
    points_total = sum(contributions, Decimal(0))
    if applicable_weight == 100:
        return points_total
    # Applicable points are bounded and exact decimals; finite local context prevents
    # an ambient Decimal context from changing rounding of the purely rational ratio.
    with localcontext() as ctx:
        ctx.prec = 28
        return (points_total * Decimal(100) / Decimal(applicable_weight)).quantize(
            CENT, rounding=ROUND_HALF_UP
        )


def validate_verdict(record: Any) -> list[str]:
    errors: list[str] = []
    if not isinstance(record, dict):
        return ["verdict record must be an object"]
    expected = weighted_total(record, errors)
    total = numeric_decimal(record.get("total"), 100)
    if total is None:
        errors.append("total must be a JSON number from 0..100 with at most two decimal places")
    elif expected is not None and total != expected:
        errors.append("total does not equal exact weighted sum or normalized applicable score")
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
        if total is None or total < Decimal(85):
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
        document = json.loads(args.path.read_text(encoding="utf-8"), parse_float=Decimal)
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
