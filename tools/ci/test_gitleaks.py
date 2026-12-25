"""Run isolated synthetic Gitleaks tests; never print generated secrets or raw logs."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import tomllib


def invoke(args, cwd):
    return subprocess.run(args, cwd=cwd, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode


def require(ok, description):
    if not ok:
        print("FAIL:", description)
        raise SystemExit(1)


def main():
    binary = str(Path(sys.argv[1]).resolve())
    config = str(Path(__file__).with_name("gitleaks.toml").resolve())
    policy = tomllib.loads(Path(config).read_text())["allowlists"]
    require(len(policy) == 1 and policy[0]["targetRules"] == ["generic-api-key"] and
            policy[0]["condition"] == "AND" and policy[0]["regexTarget"] == "secret" and
            policy[0]["paths"] == [r"^tools/devkit/skills-lock\.json$"] and
            len(policy[0]["regexes"]) == 3, "exception policy scope")
    digest = policy[0]["regexes"][0][1:-1]
    new_digest = hashlib.sha256(b"synthetic scanner negative fixture; not a real credential").hexdigest()
    common = [binary, "--config", config, "--redact=100", "--ignore-gitleaks-allow", "--no-banner"]
    with tempfile.TemporaryDirectory(prefix="ao-gitleaks-test-") as tmp:
        root = Path(tmp)
        lock = root / "tools/devkit/skills-lock.json"
        lock.parent.mkdir(parents=True)
        payload = lambda value: json.dumps({"rules/async-api-routes.md": value})
        lock.write_text(payload(digest))
        # The scanner returns 1 on finding, not a generic check failure; compare exact codes.
        require(invoke(common + ["dir", "."], root) == 0, "verified digest fixture should pass only in reviewed file")
        lock.write_text(payload(new_digest))
        require(invoke(common + ["dir", "."], root) == 1, "changed digest must remain detected")
        lock.write_text(payload(digest))
        other = root / "untrusted.json"
        other.write_text(payload(digest))
        require(invoke(common + ["dir", "."], root) == 1, "same digest in another file must remain detected")
        other.unlink()
        lock.unlink()
        # No leak in either main or side parent: generated credential exists only in the
        # merge commit and is removed in a following commit. Full-history merge diff must find it.
        def git(*args):
            require(invoke(["git", *args], root) == 0, "synthetic merge fixture setup")
        git("init", "-b", "main")
        git("config", "user.email", "ci@example.com")
        git("config", "user.name", "Synthetic CI")
        content = root / "demo.txt"
        content.write_text("synthetic base\n")
        git("add", "demo.txt")
        git("commit", "-m", "Base")
        git("checkout", "-b", "side")
        (root / "side.txt").write_text("synthetic side\n")
        git("add", "side.txt")
        git("commit", "-m", "Side")
        git("checkout", "main")
        git("merge", "--no-ff", "--no-commit", "side")
        content.write_text("api_" + "key = " + '"' + new_digest + '"\n')
        git("add", "demo.txt")
        git("commit", "-m", "Synthetic merge only")
        content.write_text("synthetic safe final\n")
        git("add", "demo.txt")
        git("commit", "-m", "Remove fixture")
        require(invoke(common + ["git", "--log-opts=--full-history --diff-merges=separate HEAD", "."], root) == 1,
                "merge-only removed synthetic secret must be detected")
    print("PASS: Gitleaks exact exception and merge-only history synthetic tests")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        print("FAIL: Gitleaks synthetic fixture could not execute safely")
        sys.exit(1)
