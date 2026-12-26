"""Materialize pinned project skills from public repositories; never execute them."""
import argparse
import hashlib
import io
import json
import pathlib
import re
import shutil
import stat
import sys
import tempfile
import urllib.request
import zipfile

if __package__:
    from .project_skill_layout import (ProjectLayoutError, read_project_source,
                                       validate_project_entries, validate_source_tree)
else:
    from project_skill_layout import (ProjectLayoutError, read_project_source,
                                      validate_project_entries, validate_source_tree)

BASE = pathlib.Path(__file__).resolve().parent
ROOT = BASE.parent.parent
LIMIT = 80 * 1024 * 1024
# Retired names are rejection-only; never materialized or selected.
LEGACY_CLIENT_NAMES = (
    "esquie-architecture-guardian", "esquie-bdd-tdd-qa",
    "esquie-engineering-loop", "esquie-python-core", "esquie-fastapi-backend",
    "esquie-typescript-core", "esquie-react-vite-frontend",
)


class LegacyClientSkillError(ValueError):
    """A separately reviewed migration must precede materialization."""


def preflight_client_destinations(root: pathlib.Path) -> None:
    """Reject legacy entries in either client before acquisition or writes."""
    for client in (".agents", ".claude"):
        client_root = root / client
        dest = client_root / "skills"
        for directory in (client_root, dest):
            try:
                mode = directory.lstat().st_mode
            except FileNotFoundError:
                break
            except OSError:
                raise LegacyClientSkillError("Invalid client skill destination") from None
            if not stat.S_ISDIR(mode):
                raise LegacyClientSkillError("Invalid client skill destination")
        else:
            for name in LEGACY_CLIENT_NAMES:
                try:
                    (dest / name).lstat()
                except FileNotFoundError:
                    continue
                except OSError:
                    raise LegacyClientSkillError("Invalid client skill destination") from None
                raise LegacyClientSkillError("Legacy client skill requires reviewed migration")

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
    if not stat.S_ISDIR(path.lstat().st_mode):
        raise ValueError("Existing skill differs; preserved")
    result = {}
    for p in path.rglob("*"):
        mode = p.lstat().st_mode
        key = p.relative_to(path).as_posix()
        if stat.S_ISDIR(mode):
            result[key + "/"] = "directory"
        elif stat.S_ISREG(mode):
            result[key] = digest(p.read_bytes())
        else:
            raise ValueError("Existing skill differs; preserved")
    return result


def plan_skill_destination(dest: pathlib.Path, skill: pathlib.Path) -> pathlib.Path | None:
    """Pure flat client destination plan, preserving different existing content."""
    name = safe_relative(skill.name)
    if len(name.parts) != 1 or dest.is_symlink() or dest.parent.is_symlink():
        raise ValueError("Invalid skill destination")
    if (dest.exists() and not dest.is_dir()
            or dest.parent.exists() and not dest.parent.is_dir()):
        raise ValueError("Invalid skill destination")
    out = dest / name
    if out.is_symlink():
        raise ValueError("Existing skill differs; preserved")
    if out.exists():
        if local_files(out) != local_files(skill):
            raise ValueError("Existing skill differs; preserved")
        return None
    return out


def _lock_pairs(pairs: list[tuple]) -> dict:
    value = {}
    for key, item in pairs:
        if key in value:
            raise ProjectLayoutError("Invalid project skill lock")
        value[key] = item
    return value


def _invalid_lock_constant(_value):
    raise ProjectLayoutError("Invalid project skill lock")


def load_lock() -> dict:
    """Read the trusted local lock with no duplicate keys; no network."""
    try:
        path = BASE / "skills-lock.json"
        if not stat.S_ISREG(path.lstat().st_mode):
            raise ProjectLayoutError("Invalid project skill lock")
        with path.open("rb") as handle:
            data = handle.read(1024 * 1024 + 1)
        if len(data) > 1024 * 1024:
            raise ProjectLayoutError("Invalid project skill lock")
        lock = json.loads(data.decode("utf-8"), object_pairs_hook=_lock_pairs,
                          parse_constant=_invalid_lock_constant)
        if (type(lock) is not dict or set(lock) != {"version", "upstream", "project"}
                or type(lock["version"]) is not int or lock["version"] != 1
                or type(lock["upstream"]) is not list or type(lock["project"]) is not list):
            raise ProjectLayoutError("Invalid project skill lock")
        return lock
    except (OSError, ValueError, TypeError, RecursionError):
        raise ProjectLayoutError("Invalid project skill lock") from None


def preflight_project_sources(lock: dict) -> dict[str, bytes]:
    """Verify local first-party sources before any upstream download or staging."""
    names = set()
    for item in lock["upstream"]:
        if (type(item) is not dict or type(item.get("name")) is not str
                or item["name"] in names):
            raise ProjectLayoutError("Invalid project skill lock")
        names.add(item["name"])
    entries = validate_project_entries(lock["project"], names)
    validate_source_tree(BASE)
    return {name: read_project_source(BASE, entry, "SKILL.md")
            for name, entry in entries.items()}

def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Copy verified skills into the project")
    parser.add_argument("--verify", action="store_true", help="Download and hash all sources without writing to project")
    args = parser.parse_args()
    lock = load_lock()
    if not args.apply and not args.verify:
        print(f"{len(lock['upstream'])} upstream + {len(lock['project'])} project skills; use --verify or --apply.")
        return
    if args.apply:
        preflight_client_destinations(ROOT)
    project_data = preflight_project_sources(lock)
    archives = {}
    with tempfile.TemporaryDirectory() as temp:
        staged = pathlib.Path(temp)
        for item in lock["upstream"] + lock["project"]:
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
                    data = project_data[item["name"]]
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
        preflight_client_destinations(ROOT)
        for client in (".agents", ".claude"):
            dest = ROOT / client / "skills"
            for directory in (ROOT / client, dest):
                if directory.is_symlink():
                    raise ValueError(f"Refusing symlink: {directory}")
            for skill in staged.iterdir():
                out = plan_skill_destination(dest, skill)
                if out is None:
                    continue
                dest.mkdir(parents=True, exist_ok=True)
                shutil.copytree(skill, out)
                assert local_files(out) == local_files(skill)
        print("Skills materialized for Codex and Claude Code.")
if __name__ == "__main__":
    try:
        main()
    except LegacyClientSkillError as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
    except ProjectLayoutError:
        print("Invalid project skill lock or source", file=sys.stderr)
        sys.exit(1)
