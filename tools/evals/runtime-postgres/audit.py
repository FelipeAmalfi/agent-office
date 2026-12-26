"""Verify exact Linux/CPython wheels and public advisory data before offline install."""
import argparse
import concurrent.futures
import hashlib
import json
import os
import re
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
LOCK = re.compile(r"([a-z0-9][a-z0-9-]*)==([0-9][a-zA-Z0-9_.+!-]*) --hash=sha256:([0-9a-f]{64})")
PYPI = re.compile(r"https://pypi[.]org/pypi/[a-z0-9-]+/[0-9][a-zA-Z0-9_.+!-]*/json")
OSV = "https://api.osv.dev/v1/querybatch"
ALIASES = {
    "Apache License, Version 2.0": "Apache-2.0",
    "Apache 2.0": "Apache-2.0",
    "MIT License": "MIT",
}
LICENSES = {
    "MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "MPL-2.0", "PSF-2.0",
    "LGPL-3.0-only", "Apache-2.0 OR MIT", "Apache-2.0 OR BSD-2-Clause",
    "MIT OR Apache-2.0", "MPL-2.0 AND (Apache-2.0 OR MIT)",
}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise ValueError("Redirect refused")


def request(url, *, body=None, max_bytes=10_000_000):
    parsed = urlsplit(url)
    allowed = (
        (PYPI.fullmatch(url) and body is None)
        or (url == OSV and body is not None)
        or (parsed.scheme == "https" and parsed.netloc == "files.pythonhosted.org"
            and parsed.path.startswith("/packages/") and parsed.path.endswith(".whl")
            and not parsed.query and not parsed.fragment and body is None)
    )
    if not allowed:
        raise ValueError("Public audit destination denied")
    opener = urllib.request.build_opener(NoRedirect())
    req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"} if body else {})
    with opener.open(req, timeout=30) as response:
        if response.url != url:
            raise ValueError("Unexpected response destination")
        data = response.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise ValueError("Audit response exceeds limit")
    return data


def load_rows():
    rows = json.loads((ROOT / "requirements.audit.json").read_text())["packages"]
    entries = {}
    for line in (ROOT / "requirements.lock.txt").read_text().splitlines():
        if not line or line.startswith("#"):
            continue
        match = LOCK.fullmatch(line)
        if match is None or match[1] in entries:
            raise ValueError("Invalid lock entry")
        entries[match[1]] = (match[2], match[3])
    if len(rows) != len(entries) or len(rows) != 41:
        raise ValueError("Audit/lock length mismatch")
    for row in rows:
        if entries.pop(row["name"]) != (row["version"], row["sha256"]):
            raise ValueError("Audit/lock mismatch")
        if ALIASES.get(row["license"], row["license"]) not in LICENSES or row["osv"]:
            raise ValueError("Unreviewed license or advisory")
    if entries:
        raise ValueError("Missing audit rows")
    return rows


def verify_metadata(row):
    data = json.loads(request(f"https://pypi.org/pypi/{row['name']}/{row['version']}/json"))
    info = data["info"]
    selected = [f for f in data["urls"] if f["filename"] == row["wheel"]]
    if len(selected) != 1:
        raise ValueError("Selected wheel absent")
    f = selected[0]
    if (f["packagetype"] != "bdist_wheel" or f.get("yanked") or f["size"] != row["wheel_bytes"]
            or f["digests"]["sha256"] != row["sha256"]):
        raise ValueError("Exact public wheel metadata mismatch")
    recorded = ALIASES.get(row["license"], row["license"])
    # Older releases expose license strings or classifiers rather than SPDX.
    license_fields = [info.get("license_expression"), info.get("license")]
    license_fields += [x.rsplit(" :: ", 1)[-1] for x in info.get("classifiers", []) if x.startswith("License :: ")]
    if recorded not in {ALIASES.get(x, x) for x in license_fields if x}:
        raise ValueError(f"License metadata differs for {row['name']}")
    return row, f["url"]


def check_osv(rows):
    query = {"queries": [{"package": {"ecosystem": "PyPI", "name": r["name"]}, "version": r["version"]} for r in rows]}
    results = json.loads(request(OSV, body=json.dumps(query).encode()))["results"]
    if len(results) != len(rows):
        raise ValueError("Advisory response length mismatch")
    findings = [(row["name"], [x["id"] for x in result.get("vulns", [])])
                for row, result in zip(rows, results, strict=True) if result.get("vulns")]
    if findings:
        print("STOP: known advisory IDs", findings)
        raise ValueError("Dependency advisory found")


def download(item, folder):
    row, url = item
    body = request(url, max_bytes=row["wheel_bytes"])
    if len(body) != row["wheel_bytes"] or hashlib.sha256(body).hexdigest() != row["sha256"]:
        raise ValueError("Wheel bytes/hash mismatch")
    if Path(row["wheel"]).name != row["wheel"] or not row["wheel"].endswith(".whl"):
        raise ValueError("Invalid wheel filename")
    with (folder / row["wheel"]).open("xb") as handle:
        handle.write(body)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--wheelhouse", type=Path, help="Empty new private directory; download only after fresh audit")
    args = parser.parse_args()
    rows = load_rows()
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        items = list(pool.map(verify_metadata, rows))
    check_osv(rows)
    print(f"PASS: {len(rows)} exact wheel metadata/license rows; fresh OSV returned no known IDs (limited coverage)")
    if args.wheelhouse:
        folder = args.wheelhouse
        folder.mkdir(mode=0o700)
        if folder.is_symlink() or folder.stat().st_uid != os.getuid():
            raise ValueError("Wheelhouse must be private")
        # Download happens only after complete metadata and advisory review.
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            list(pool.map(lambda item: download(item, folder), items))
        print(f"PASS: exact wheel bytes verified ({sum(r['wheel_bytes'] for r in rows)} compressed bytes)")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Assertions required")
    try:
        main()
    except Exception as exc:
        # No URLs, proxy or raw remote errors.
        if isinstance(exc, ValueError) and str(exc).startswith("License metadata differs for "):
            print(str(exc))
        raise SystemExit("Audit failed closed; no installation")
