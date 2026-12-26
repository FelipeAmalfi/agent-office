"""Pure runner output checks, not a substitute for PostgreSQL acceptance."""
import contextlib
import io
import json
import unittest

from run_ci import clean_output


SETUP="PASS isolated setup/migration owner and fixture roles"
ACCEPTANCE=(
    "PASS L1/L2/L4: scoped checkpoint, owned crash, new process, 2 attempts/1 logical effect",
    "PASS L3: before node checkpoint and lost response after durable completion",
    "PASS L5: explicit approval, fenced revocation, cancel, budget, deadline",
    "PASS L6: runtime role/verified TLS/negative connection checks",
)


def metrics(**changes):
    row={"ms":[1,2,3],"median_ms":2,"range_ms":[1,3]}
    return json.dumps({
        "warm":{"baseline":row,"langgraph":row},"cold_first_pause_ms":10,"cold_recovery_ms":11,
        "rss_kib":12,"database_bytes":13,"configured_model_calls":0,"external_effects":0,
        **changes,
    })


class RedactedStages(unittest.TestCase):
    def test_only_fixed_diagnostics_are_printed(self):
        out=io.StringIO()
        with contextlib.redirect_stdout(out):
            complete=clean_output(
                "STAGE offline install complete\n"
                "STOP entry: environment\n"
                "STOP entry: synthetic-sensitive-marker\n"
                "raw synthetic-sensitive-marker\n", "setup")
        self.assertFalse(complete)
        self.assertIn("STAGE offline install complete",out.getvalue())
        self.assertIn("STOP entry: environment",out.getvalue())
        self.assertNotIn("synthetic-sensitive-marker",out.getvalue())

    def assert_result(self, mode, lines, expected):
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(clean_output("\n".join(lines),mode),expected)

    def test_wrong_mode_marker_does_not_replace_setup(self):
        self.assert_result("setup",[ACCEPTANCE[0]],False)

    def test_acceptance_requires_exact_markers_not_count(self):
        self.assert_result("acceptance",[SETUP,*ACCEPTANCE[:3],metrics()],False)

    def test_duplicate_marker_is_not_extra_proof(self):
        self.assert_result("acceptance",[*ACCEPTANCE,ACCEPTANCE[0],metrics()],False)

    def test_nonzero_model_and_effect_calls_refuse_evidence(self):
        for field in ("configured_model_calls","external_effects"):
            with self.subTest(field=field):
                self.assert_result("acceptance",[*ACCEPTANCE,metrics(**{field:1})],False)

    def test_exact_acceptance_markers_and_zero_metrics_pass(self):
        self.assert_result("acceptance",[*ACCEPTANCE,metrics()],True)

    def test_setup_requires_actual_completion_marker(self):
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertFalse(clean_output("PASS fake setup", "setup"))
            self.assertTrue(clean_output("PASS isolated setup/migration owner and fixture roles", "setup"))


if __name__=="__main__":
    unittest.main()
