"""Materialize pinned project skills from public repositories; never execute them."""
import argparse
import hashlib
import io
import json
import pathlib
import re
import shutil
import tempfile
import urllib.request
import zipfile

BASE = pathlib.Path(__file__).resolve().parent
ROOT = BASE.parent.parent
LOCK = json.loads((BASE / "skills-lock.json").read_text())
LIMIT = 80 * 1024 * 1024

def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()

def safe_relative(name: str) -> pathlib.PurePosixPath:
    p = pathlib.PurePosixPath(name)
    if p.is_absolute() or ".." in p.parts or "\\" in name:
        raise ValueError(f"Unsafe path: {name}")
    return p

def get_archive(repo: str, commit: str) -> zipfile.ZipFile:
    if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repo) or not re.fullmatch(r"[a-f0-9]{40}", commit):
        raise ValueError("Invalid pinned repository or revision")
    addr = f"https://codeload.github.com/{repo}/zip/{commit}"
    req = urllib.request.Request(addr, headers={"User-Agent": "agent-office-devkit"})
    with urllib.request.urlopen(req, timeout=120) as response:
        data = response.read(LIMIT + 1)
    if len(data) > LIMIT:
        raise ValueError(f"Archive too large: {repo}")
    return zipfile.ZipFile(io.BytesIO(data))

def local_files(path: pathlib.Path) -> dict[str, str]:
    return {p.relative_to(path).as_posix(): digest(p.read_bytes())
            for p in path.rglob("*") if p.is_file() and not p.is_symlink()}

def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Copy verified skills into the project")
    parser.add_argument("--verify", action="store_true", help="Download and hash all sources without writing to project")
    args = parser.parse_args()
    if not args.apply and not args.verify:
        print(f"{len(LOCK['upstream'])} upstream + {len(LOCK['project'])} project skills; use --verify or --apply.")
        return
    archives = {}
    with tempfile.TemporaryDirectory() as temp:
        staged = pathlib.Path(temp)
        for item in LOCK["upstream"] + LOCK["project"]:
            name = safe_relative(item["name"])
            if len(name.parts) != 1:
                raise ValueError("Invalid skill name")
            target = staged / name
            target.mkdir()
            for rel, expected in item["sha256"].items():
                safe = safe_relative(rel)
                if "repository" in item:
                    key = (item["repository"], item["commit"])
                    if key not in archives:
                        archives[key] = get_archive(*key)
                    z = archives[key]
                    suffix = "/" + item["path"] + "/" + safe.as_posix()
                    matches = [n for n in z.namelist() if n.endswith(suffix)]
                    if len(matches) != 1:
                        raise ValueError(f"Missing or ambiguous {name}/{rel}")
                    info = z.getinfo(matches[0])
                    if info.file_size > 8 * 1024 * 1024:
                        raise ValueError("Oversize skill file")
                    data = z.read(info)
                else:
                    data = (BASE / "skills" / name / safe).read_bytes()
                if digest(data) != expected:
                    raise ValueError(f"Integrity mismatch: {name}/{rel}; review the lock file")
                out = target / safe
                out.parent.mkdir(parents=True, exist_ok=True)
                out.write_bytes(data)
            if not (target / "SKILL.md").is_file():
                raise ValueError(f"No SKILL.md: {name}")
            print("VERIFIED", name)
        if not args.apply:
            return
        for client in (".agents", ".claude"):
            dest = ROOT / client / "skills"
            for directory in (ROOT / client, dest):
                if directory.is_symlink():
                    raise ValueError(f"Refusing symlink: {directory}")
            for skill in staged.iterdir():
                out = dest / skill.name
                if out.is_symlink():
                    raise ValueError(f"Refusing symlink: {out}")
                if out.exists():
                    if local_files(out) != local_files(skill):
                        raise ValueError(f"Existing skill differs; preserved: {out}")
                    continue
                dest.mkdir(parents=True, exist_ok=True)
                shutil.copytree(skill, out)
                assert local_files(out) == local_files(skill)
        print("Skills materialized for Codex and Claude Code.")
if __name__ == "__main__":
    main()
