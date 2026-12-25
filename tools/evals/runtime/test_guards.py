"""Deterministic local input/redirect guard checks; no network or framework imports."""

import os
import tempfile
import unittest
import urllib.request
from pathlib import Path
from unittest.mock import patch

from check_audit import NoRedirect, metadata
from probe import _REQUIRED_ENV, safe_environment


class EnvironmentTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.home = Path(self.temp.name) / "home"
        self.home.mkdir(mode=0o700)
        self.values = {**_REQUIRED_ENV, "HOME": str(self.home)}

    def test_real_private_empty_home(self):
        self.assertTrue(safe_environment(self.values, require_empty_home=True))
        (self.home / "synthetic").write_text("fixture")
        self.assertFalse(safe_environment(self.values, require_empty_home=True))
        self.assertTrue(safe_environment(self.values, require_empty_home=False))

    def test_symlink_and_mode_denied(self):
        alias = self.home.with_name("alias")
        alias.symlink_to(self.home, target_is_directory=True)
        self.assertFalse(
            safe_environment(
                {**self.values, "HOME": str(alias)}, require_empty_home=True
            )
        )
        self.home.chmod(0o755)
        self.assertFalse(safe_environment(self.values, require_empty_home=True))
        self.home.chmod(0o700)
        with patch("probe.os.getuid", return_value=os.getuid() + 1):
            self.assertFalse(safe_environment(self.values, require_empty_home=True))

    def test_wrong_missing_or_ambient_flags(self):
        for key in _REQUIRED_ENV:
            with self.subTest(key=key):
                self.assertFalse(
                    safe_environment(
                        {**self.values, key: "wrong"}, require_empty_home=True
                    )
                )
                absent = {k: v for k, v in self.values.items() if k != key}
                self.assertFalse(safe_environment(absent, require_empty_home=True))
        self.assertFalse(
            safe_environment(
                {**self.values, "AWS_ACCESS_KEY_ID": "synthetic"},
                require_empty_home=True,
            )
        )


class MetadataTests(unittest.TestCase):
    def test_redirect_is_denied_before_following(self):
        with self.assertRaisesRegex(ValueError, "Metadata redirects forbidden"):
            NoRedirect().redirect_request(
                urllib.request.Request("https://pypi.org/pypi/sample/1.0/json"),
                None,
                302,
                "redirect",
                {},
                "https://untrusted.example.test/fixture",
            )

    def test_unapproved_endpoint_or_body_rejected_before_open(self):
        with patch("check_audit._OPENER.open") as opener:
            for url, body in (
                ("http://pypi.org/pypi/sample/1.0/json", None),
                ("https://pypi.org.evil.test/pypi/sample/1.0/json", None),
                ("https://pypi.org/pypi/sample/1.0/json?x=1", None),
                ("https://pypi.org/pypi/../1.0/json", None),
                ("https://pypi.org/pypi/sample/1.0/json", b"synthetic"),
                ("https://api.osv.dev/v1/querybatch", None),
            ):
                with self.subTest(url=url):
                    with self.assertRaises(ValueError):
                        metadata(url, body)
            opener.assert_not_called()


if __name__ == "__main__":
    unittest.main()
