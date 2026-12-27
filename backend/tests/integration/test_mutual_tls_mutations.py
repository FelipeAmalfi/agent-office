"""AO032 sensitivity control: weakening one protection must fail the test that covers it.

Mutants live only in a temporary copy. This was written after the implementation; it is
not a RED step and does not replace one.
"""

from __future__ import annotations

import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

TESTS = Path(__file__).resolve().parents[1]
SERVICE = Path("topology/mutual_tls_service.py")
PROOF = Path("integration/test_mutual_tls.py")
REQUIRED = "    context.verify_mode = ssl.CERT_REQUIRED\n"
LOAD = "        self.tls = tls_context(ssl.Purpose.CLIENT_AUTH, material)\n"
BIND = "        super().__init__((HOST, port), MutualTlsHandler)\n"
USER = '        elif self.path == "/user-operation":\n'

# name: (original, weakened, test that must fail)
MUTANTS: dict[str, tuple[str, str, str]] = {
    "server_requests_no_certificate": (
        REQUIRED,
        "    context.check_hostname = not server_side\n"
        "    context.verify_mode = ssl.CERT_NONE if server_side else ssl.CERT_REQUIRED\n",
        "test_w3_untrusted_issuer_with_identical_names_is_refused",
    ),
    "client_certificate_is_optional": (
        REQUIRED,
        "    context.verify_mode = ssl.CERT_OPTIONAL if server_side else ssl.CERT_REQUIRED\n",
        "test_w2_missing_client_certificate_is_refused",
    ),
    "any_trusted_workload_is_admitted": (
        "if caller not in self.server.callers:",
        "if False:",
        "test_w6_trusted_but_unlisted_or_ambiguous_workload_is_refused",
    ),
    "ambiguous_uri_is_accepted": (
        "if len(uris) == 1 else None",
        "if uris else None",
        "test_w6_trusted_but_unlisted_or_ambiguous_workload_is_refused",
    ),
    "client_skips_server_chain_and_name": (
        REQUIRED,
        "    context.check_hostname = False\n"
        "    context.verify_mode = ssl.CERT_REQUIRED if server_side else ssl.CERT_NONE\n",
        "test_w7_client_refuses_an_unverified_server",
    ),
    "client_ignores_server_workload": (
        "if server != workload_uri(target):",
        "if False:",
        "test_w7_client_requires_the_exact_server_workload",
    ),
    "tls12_is_allowed": (
        "ssl.TLSVersion.TLSv1_3",
        "ssl.TLSVersion.TLSv1_2",
        "test_w8_older_protocol_and_plaintext_are_refused",
    ),
    "declared_principal_is_trusted": (
        USER,
        '        elif self.headers.get("X-Principal"):\n'
        '            self._reply(200, {"user": self.headers["X-Principal"]})\n' + USER,
        "test_w9_valid_workload_cannot_declare_a_user",
    ),
    "port_opens_before_material_is_loaded": (
        LOAD + BIND,
        BIND + LOAD,
        "test_w10_missing_material_fails_before_binding",
    ),
}


def run_copy(root: Path, source: str, *tests: str) -> subprocess.CompletedProcess[str]:
    for relative in (SERVICE, PROOF):
        (root / relative).parent.mkdir(parents=True)
        shutil.copyfile(TESTS / relative, root / relative)
    (root / SERVICE).write_text(source)
    names = [f"MutualTlsTest.{name}" for name in tests]
    return subprocess.run(
        [sys.executable, "-B", str(root / PROOF), *names],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )


class MutualTlsMutationTest(unittest.TestCase):
    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory(prefix="ao032-mutants-")
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.source = (TESTS / SERVICE).read_text()

    def test_unchanged_copy_passes_every_targeted_test(self) -> None:
        targets = sorted({target for _, _, target in MUTANTS.values()})
        result = run_copy(self.root / "unchanged", self.source, *targets)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(f"Ran {len(targets)} tests", result.stderr)

    def test_each_weakened_copy_fails_its_targeted_test(self) -> None:
        for name, (original, weakened, target) in MUTANTS.items():
            with self.subTest(mutant=name):
                self.assertEqual(self.source.count(original), 1, "mutation must apply once")
                mutant = self.source.replace(original, weakened)
                result = run_copy(self.root / name, mutant, target)
                self.assertNotEqual(result.returncode, 0)
                # A failed assertion, not a mutant that merely crashes the test.
                self.assertRegex(result.stderr, re.compile(rf"^FAIL: {target} ", re.MULTILINE))


if __name__ == "__main__":
    unittest.main()
