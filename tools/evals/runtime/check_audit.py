"""Verify recorded eval locks; optional refresh uses only public PyPI and OSV metadata."""

import argparse
import concurrent.futures
import json
import re
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
LINE = re.compile(
    r"([A-Za-z0-9][A-Za-z0-9_.-]*)==([0-9][A-Za-z0-9_.+!-]*) --hash=sha256:([0-9a-f]{64})"
)


_PYPI_METADATA = re.compile(
    r"https://pypi[.]org/pypi/[A-Za-z0-9][A-Za-z0-9_.-]*/[0-9][A-Za-z0-9_.+!-]*/json"
)
_OSV_QUERY = "https://api.osv.dev/v1/querybatch"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError("Metadata redirects forbidden")


_OPENER = urllib.request.build_opener(NoRedirect())


def metadata(url: str, body: bytes | None = None) -> dict:
    if not (
        (_PYPI_METADATA.fullmatch(url) and body is None)
        or (url == _OSV_QUERY and body is not None)
    ):
        raise ValueError("Only exact public PyPI metadata or OSV querybatch is allowed")
    request = urllib.request.Request(
        url, data=body, headers={"Content-Type": "application/json"} if body else {}
    )
    with _OPENER.open(request, timeout=30) as response:
        if response.url != url:
            raise ValueError("Unexpected metadata endpoint")
        return json.load(response)


def validate(engine: str) -> list[dict]:
    recorded = json.loads((ROOT / f"{engine}.audit.json").read_text())["packages"]
    entries = {}
    for line in (ROOT / f"{engine}.lock.txt").read_text().splitlines():
        if line.startswith("#") or not line:
            continue
        match = LINE.fullmatch(line)
        if match is None or match[1] in entries:
            raise ValueError("Invalid exact eval lock")
        entries[match[1]] = (match[2], match[3])
    assert len(entries) == len(recorded)
    assert len({row["name"] for row in recorded}) == len(recorded)
    for row in recorded:
        assert entries[row["name"]] == (row["version"], row["sha256"])
        assert row["license"] and row["license_source"] and not row["osv"]
    return recorded


def refresh(rows: list[dict]) -> None:
    def verify_wheel(row):
        doc = metadata(f"https://pypi.org/pypi/{row['name']}/{row['version']}/json")
        assert any(
            f["filename"] == row["wheel"]
            and f["digests"]["sha256"] == row["sha256"]
            and not f.get("yanked")
            and f["packagetype"] == "bdist_wheel"
            for f in doc["urls"]
        )

    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as executor:
        list(executor.map(verify_wheel, rows))
    query = {
        "queries": [
            {
                "package": {"ecosystem": "PyPI", "name": row["name"]},
                "version": row["version"],
            }
            for row in rows
        ]
    }
    result = metadata("https://api.osv.dev/v1/querybatch", json.dumps(query).encode())[
        "results"
    ]
    assert len(result) == len(rows)
    findings = [
        (row["name"], row["version"], [v["id"] for v in answer.get("vulns", [])])
        for row, answer in zip(rows, result, strict=True)
        if answer.get("vulns")
    ]
    if findings:
        print("STOP: published advisory findings:", findings)
        raise SystemExit(1)
    print(
        "PASS: current public OSV query returned no known advisory IDs; coverage limited"
    )


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Assertions required for evaluation")
    parser = argparse.ArgumentParser()
    parser.add_argument("engine", choices=("langgraph", "crewai"))
    parser.add_argument(
        "--refresh", action="store_true", help="read public metadata before install"
    )
    args = parser.parse_args()
    packages = validate(args.engine)
    print(
        f"PASS: {len(packages)} recorded exact wheel hashes and license rows; historical audit only"
    )
    if args.refresh:
        refresh(packages)
