"""Pure runner output checks, not a substitute for PostgreSQL acceptance."""
import contextlib
import io
import unittest

from run_ci import clean_output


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

    def test_setup_requires_actual_completion_marker(self):
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertFalse(clean_output("PASS fake setup", "setup"))
            self.assertTrue(clean_output("PASS isolated setup/migration owner and fixture roles", "setup"))


if __name__=="__main__":
    unittest.main()
