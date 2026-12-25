"""Gitleaks report metadata only; never emit match, secret, message or author."""
import hashlib
import json
import re
import sys
from pathlib import Path
from collections import Counter


def summarize(raw):
    if not isinstance(raw, list):
        return "Report unavailable or malformed"
    rules = Counter()
    locations = []
    for item in raw:
        if not isinstance(item, dict):
            return "Report malformed"
        rule = item.get("RuleID")
        if not isinstance(rule, str) or not re.fullmatch(r"[a-z0-9-]{1,80}", rule):
            rule = "(redacted rule)"
        rules[rule] += 1
        file = item.get('File')
        line = item.get('StartLine')
        if isinstance(file, str) and isinstance(line, int) and 0 < line < 10000000:
            path = file.removeprefix('./')
            locations.append(hashlib.sha256(path.encode('utf-8')).hexdigest()[:20] + ':' + str(line))
    return "Finding count: " + str(len(raw)) + "; rules: " + ", ".join(f"{r}={n}" for r,n in sorted(rules.items())) + "; path-digests: " + ", ".join(sorted(locations))


if __name__ == "__main__":
    try:
        print(summarize(json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))))
    except (OSError, ValueError, IndexError):
        print("Scanner report unavailable; investigate scanner execution failure")
