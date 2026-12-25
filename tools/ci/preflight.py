"""Stdlib-only CI dependency lock preflight, before installing any package."""
from pathlib import Path
import hashlib
import sys

LOCK_DIGEST = "efa998f173b20c86eb230d3f2fdd5888c12bc22d69f75410528a1cd3e6bfafd6"

def valid(raw: bytes) -> bool:
    return hashlib.sha256(raw).hexdigest() == LOCK_DIGEST

if __name__ == "__main__":
    try:
        ok = valid(Path("tools/ci/requirements.txt").read_bytes())
    except OSError:
        ok = False
    if not ok:
        print("FAIL: CI tooling lock differs from reviewed exact artifact set")
        sys.exit(1)
    print("PASS: CI tooling lock digest matches reviewed artifact set")
