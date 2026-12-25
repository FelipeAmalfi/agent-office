"""Offline fixture tests; JSON Schema tests run only if jsonschema is installed."""
from __future__ import annotations

import json
from decimal import Decimal
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from validate_records import validate_handoff, validate_verdict  # noqa: E402

try:
    from jsonschema import Draft202012Validator
except ImportError:
    Draft202012Validator = None


H = "2222222222222222222222222222222222222222"


def read(name):
    return json.loads((ROOT / name).read_text(encoding="utf-8"), parse_float=Decimal)


def valid_verdict():
    value = read("examples/verdict.json")
    value.update(
        verdict="PASS",
        scores={"architecture": 25, "spec_contract": 20, "security_hitl": 20,
                "tests": 20, "maintainability": 10, "observability_cost": 5},
        total=100,
        findings=[],
        checks=[{"name": "synthetic-gate", "required": True, "status": "success",
                 "reference": "synthetic-ci", "head_sha": H}],
        evidence=[{"kind": "ci", "reference": "synthetic-ci", "status": "pass", "head_sha": H}],
        specialist_review_refs=[{"role": role, "reference": "synthetic-" + role, "head_sha": H}
                                for role in ("architecture-guardian", "qa", "appsec")],
    )
    return value


def valid_handoff(status):
    value = read("examples/handoff.json")
    value.update(status=status, evidence=[{"kind": "diff", "reference": "synthetic-diff",
                                           "status": "observed", "head_sha": H}])
    if status in {"WAITING_HUMAN", "DONE"}:
        value["verdict_ref"] = "synthetic-verdict"
    if status == "DONE":
        value["merge_ref"] = "synthetic-merge"
    return value


class SemanticTests(unittest.TestCase):
    def test_valid_synthetic_records(self):
        self.assertEqual(validate_verdict(valid_verdict()), [])
        self.assertEqual(validate_verdict(read("examples/verdict.json")), [])
        self.assertEqual(validate_handoff(read("examples/handoff.json")), [])
        for status in ("READY_FOR_REVIEW", "WAITING_HUMAN", "DONE"):
            self.assertEqual(validate_handoff(valid_handoff(status)), [])

    def test_inconsistent_total(self):
        value = valid_verdict()
        value["total"] = 99
        self.assertTrue(validate_verdict(value))

    def test_decimal_fixtures_and_exact_sum(self):
        value = read("examples/verdict-decimal.json")
        self.assertEqual(validate_verdict(value), [])
        self.assertEqual(value["total"], Decimal("95.95"))
        value["scores"]["observability_cost"] = Decimal("3.65")
        value["total"] = Decimal("95.1")
        self.assertEqual(validate_verdict(value), [])
        value["total"] = Decimal("95.11")
        self.assertTrue(validate_verdict(value))

    def test_decimal_precision_and_non_finite_rejected(self):
        for points in (Decimal("24.501"), Decimal("NaN"), Decimal("Infinity"), "24.50"):
            with self.subTest(points=points):
                value = read("examples/verdict-decimal.json")
                value["scores"]["architecture"] = points
                self.assertTrue(validate_verdict(value))
        value = read("examples/verdict-decimal.json")
        value["total"] = Decimal("95.9501")
        self.assertTrue(validate_verdict(value))

    def test_na_normalization_and_invalid_justifications(self):
        value = read("examples/verdict-na.json")
        self.assertEqual(validate_verdict(value), [])
        self.assertEqual(value["total"], Decimal("95.27"))
        value["total"] = Decimal("90.51")
        self.assertTrue(validate_verdict(value))
        value = read("examples/verdict-na.json")
        value["not_applicable"] = {}
        self.assertTrue(validate_verdict(value))
        value = read("examples/verdict-na.json")
        value["not_applicable"]["observability_cost"] = "   "
        self.assertTrue(validate_verdict(value))
        value = read("examples/verdict-decimal.json")
        value["not_applicable"]["observability_cost"] = "not excluded"
        self.assertTrue(validate_verdict(value))
        value = read("examples/verdict-na.json")
        value["scores"] = {k: None for k in value["scores"]}
        value["not_applicable"] = {k: "synthetic" for k in value["scores"]}
        self.assertTrue(validate_verdict(value))

    def test_invalid_weight_bool_and_bounds(self):
        for score in (True, "25", 26, -1):
            with self.subTest(score=score):
                value = valid_verdict()
                value["scores"]["architecture"] = score
                self.assertTrue(validate_verdict(value))

    def test_pass_missing_or_unrun_evidence(self):
        for rows in ([], [{"kind": "ci", "reference": "synthetic", "status": "not_run", "head_sha": H}]):
            value = valid_verdict()
            value["evidence"] = rows
            self.assertTrue(validate_verdict(value))

    def test_pass_missing_required_check(self):
        for checks in ([], [{"name": "optional", "required": False, "status": "success",
                             "reference": "synthetic", "head_sha": H}]):
            value = valid_verdict()
            value["checks"] = checks
            self.assertTrue(validate_verdict(value))

    def test_required_not_run_pending_failed_not_applicable(self):
        for status in ("not_run", "pending", "failure", "not_applicable"):
            with self.subTest(status=status):
                value = valid_verdict()
                value["checks"][0]["status"] = status
                self.assertTrue(validate_verdict(value))

    def test_high_critical_open(self):
        for severity in ("high", "critical"):
            value = valid_verdict()
            value["findings"] = [{"severity": severity, "status": "open"}]
            self.assertTrue(validate_verdict(value))

    def test_missing_or_duplicate_specialist_dependency(self):
        value = valid_verdict()
        value["specialist_review_refs"].pop()
        self.assertTrue(validate_verdict(value))
        value = valid_verdict()
        value["specialist_review_refs"][2]["role"] = "qa"
        self.assertTrue(validate_verdict(value))
        value = valid_verdict()
        value["specialist_review_refs"][2]["reference"] = value["specialist_review_refs"][1]["reference"]
        self.assertTrue(validate_verdict(value))

    def test_stale_check_evidence_review(self):
        for field in ("checks", "evidence", "specialist_review_refs"):
            with self.subTest(field=field):
                value = valid_verdict()
                value[field][0]["head_sha"] = "3333333333333333333333333333333333333333"
                self.assertTrue(validate_verdict(value))

    def test_late_handoff_required_fields(self):
        for status in ("READY_FOR_REVIEW", "WAITING_HUMAN", "DONE"):
            for field in ("head_sha", "pr", "diff_ref", "evidence"):
                with self.subTest(status=status, field=field):
                    value = valid_handoff(status)
                    del value[field]
                    self.assertTrue(validate_handoff(value))

    def test_handoff_not_run_or_stale(self):
        for status in ("READY_FOR_REVIEW", "WAITING_HUMAN", "DONE"):
            with self.subTest(status=status):
                value = valid_handoff(status)
                value["evidence"][0]["status"] = "not_run"
                self.assertTrue(validate_handoff(value))
                value = valid_handoff(status)
                value["evidence"][0]["head_sha"] = "3333333333333333333333333333333333333333"
                self.assertTrue(validate_handoff(value))

    def test_waiting_requires_verdict_done_requires_merge(self):
        for status, field in (("WAITING_HUMAN", "verdict_ref"), ("DONE", "merge_ref")):
            value = valid_handoff(status)
            del value[field]
            self.assertTrue(validate_handoff(value))


@unittest.skipIf(Draft202012Validator is None, "Optional jsonschema is not installed")
class SchemaTests(unittest.TestCase):
    def test_all_schemas_valid(self):
        for name in ("handoff.schema.json", "specialist-review.schema.json", "verdict.schema.json"):
            Draft202012Validator.check_schema(read(name))

    def test_valid_examples(self):
        vv = Draft202012Validator(read("verdict.schema.json"))
        hv = Draft202012Validator(read("handoff.schema.json"))
        self.assertTrue(vv.is_valid(read("examples/verdict.json")))
        self.assertTrue(vv.is_valid(valid_verdict()))
        self.assertTrue(hv.is_valid(read("examples/handoff.json")))
        for status in ("READY_FOR_REVIEW", "WAITING_HUMAN", "DONE"):
            self.assertTrue(hv.is_valid(valid_handoff(status)))

    def test_schema_decimal_and_na(self):
        validator = Draft202012Validator(read("verdict.schema.json"))
        self.assertTrue(validator.is_valid(read("examples/verdict-decimal.json")))
        self.assertTrue(validator.is_valid(read("examples/verdict-na.json")))
        value = read("examples/verdict-na.json")
        value["not_applicable"] = {}
        self.assertFalse(validator.is_valid(value))
        value = read("examples/verdict-decimal.json")
        value["not_applicable"]["observability_cost"] = "not excluded"
        self.assertFalse(validator.is_valid(value))
        value = read("examples/verdict-na.json")
        value["scores"] = {k: None for k in value["scores"]}
        value["not_applicable"] = {k: "synthetic" for k in value["scores"]}
        self.assertFalse(validator.is_valid(value))

    def test_schema_rejects_empty_checks_evidence_required_not_run(self):
        validator = Draft202012Validator(read("verdict.schema.json"))
        for field in ("checks", "evidence"):
            value = valid_verdict()
            value[field] = []
            self.assertFalse(validator.is_valid(value))
        for status in ("not_run", "pending", "failure", "not_applicable"):
            value = valid_verdict()
            value["checks"][0]["status"] = status
            self.assertFalse(validator.is_valid(value))
        value = valid_verdict()
        value["evidence"][0]["status"] = "not_run"
        self.assertFalse(validator.is_valid(value))
        value = valid_verdict()
        value["checks"][0]["required"] = False
        self.assertFalse(validator.is_valid(value))

    def test_schema_rejects_late_handoff_missing_fields(self):
        validator = Draft202012Validator(read("handoff.schema.json"))
        for status in ("READY_FOR_REVIEW", "WAITING_HUMAN", "DONE"):
            for field in ("head_sha", "pr", "diff_ref", "evidence"):
                value = valid_handoff(status)
                del value[field]
                self.assertFalse(validator.is_valid(value))
        for status, field in (("WAITING_HUMAN", "verdict_ref"), ("DONE", "merge_ref")):
            value = valid_handoff(status)
            del value[field]
            self.assertFalse(validator.is_valid(value))

    def test_json_schema_cannot_add_scores_semantic_validator_rejects(self):
        value = valid_verdict()
        value["total"] = 99
        self.assertTrue(Draft202012Validator(read("verdict.schema.json")).is_valid(value))
        self.assertTrue(validate_verdict(value))


if __name__ == "__main__":
    unittest.main()
