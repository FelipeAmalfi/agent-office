"""Validate the finite, trusted project skill catalog offline; never execute a skill.

The lock provides local integrity, not authorization, provenance attestation or
model competency. The explicit profile is an input, never inferred from code.
"""
from __future__ import annotations

import hashlib
import json
import pathlib
import re
import stat
import sys
import tomllib

CATALOG = "tools/devkit/project-skills.json"
LOCK = "tools/devkit/skills-lock.json"
SKILLS_DIR = "tools/devkit/skills"
MAX_BYTES = 1024 * 1024
ERROR = "Invalid project skill catalog"
GUARD = "esquie-architecture-guardian"
QA = "esquie-bdd-tdd-qa"
LOOP = "esquie-engineering-loop"
PYTHON = "esquie-python-core"
FASTAPI = "esquie-fastapi-backend"
TS = "esquie-typescript-core"
REACT = "esquie-react-vite-frontend"
FAMILIES = {
    GUARD: "core", QA: "core", LOOP: "core",
    PYTHON: "language", FASTAPI: "framework", TS: "language", REACT: "framework",
}
PROFILE_SPECS = {
    "python-fastapi": (["python", "fastapi"], FASTAPI, "backend/pyproject.toml",
                       (GUARD, QA, LOOP, PYTHON, FASTAPI)),
    "typescript-react-vite": (["typescript", "react", "vite"], REACT, "frontend/package.json",
                              (GUARD, QA, LOOP, TS, REACT)),
}
_ID = re.compile(r"[a-z][a-z0-9-]{0,63}\Z")
_SHA = re.compile(r"[a-f0-9]{64}\Z")
_COMMIT = re.compile(r"[a-f0-9]{40}\Z")
_REPO = re.compile(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+\Z")


class CatalogError(ValueError):
    """Fixed public diagnostic; do not include untrusted paths or contents."""


def require(condition: bool) -> None:
    if not condition:
        raise CatalogError(ERROR)


def exact(value, keys: set[str]) -> dict:
    require(type(value) is dict and set(value) == keys)
    return value


def items(value) -> list:
    require(type(value) is list)
    return value


def matches(value, pattern: re.Pattern[str]) -> bool:
    return type(value) is str and pattern.fullmatch(value) is not None


def safe_relative(value) -> bool:
    if type(value) is not str or not value or "\\" in value or value.startswith("/"):
        return False
    p = pathlib.PurePosixPath(value)
    return (
        not p.is_absolute()
        and bool(p.parts) and p.as_posix() == value
        and all(part not in {".", ".."} and ":" not in part for part in p.parts)
        and all(ord(ch) >= 32 and ord(ch) != 127 for ch in value)
    )


def checked_path(root: pathlib.Path, relative: str, directory: bool = False) -> pathlib.Path:
    """Inspect the trusted checkout, not arbitrary external locations."""
    require(safe_relative(relative))
    require(stat.S_ISDIR(root.lstat().st_mode))
    path = root
    parts = pathlib.PurePosixPath(relative).parts
    for i, part in enumerate(parts):
        path = path / part
        mode = path.lstat().st_mode
        is_dir = directory or i < len(parts) - 1
        require(stat.S_ISDIR(mode) if is_dir else stat.S_ISREG(mode))
    return path


def read_local(root: pathlib.Path, relative: str) -> bytes:
    path = checked_path(root, relative)
    with path.open("rb") as handle:
        data = handle.read(MAX_BYTES + 1)
    require(len(data) <= MAX_BYTES)
    return data


def pairs(values: list[tuple]) -> dict:
    output = {}
    for key, value in values:
        require(key not in output)
        output[key] = value
    return output


def invalid_constant(_value):
    raise CatalogError(ERROR)


def read_json(root: pathlib.Path, path: str):
    return json.loads(read_local(root, path).decode("utf-8"),
                      object_pairs_hook=pairs, parse_constant=invalid_constant)


def ids(records: list, key: str) -> dict:
    output = {}
    for record in records:
        require(type(record) is dict and matches(record.get(key), _ID))
        identifier = record[key]
        require(identifier not in output)
        output[identifier] = record
    return output


def check_lock(root: pathlib.Path) -> dict[str, str]:
    lock = exact(read_json(root, LOCK), {"version", "upstream", "project"})
    require(type(lock["version"]) is int and lock["version"] == 1)
    upstream = ids(items(lock["upstream"]), "name")
    project = ids(items(lock["project"]), "name")
    require(set(project) == set(FAMILIES) and not (project.keys() & upstream.keys()))
    # Validate locked upstream metadata only. Never read, download or execute upstream files.
    for entry in upstream.values():
        exact(entry, {"name", "repository", "commit", "path", "sha256"})
        require(matches(entry["repository"], _REPO)
                and all(part not in {".", ".."} for part in entry["repository"].split("/"))
                and matches(entry["commit"], _COMMIT) and safe_relative(entry["path"]))
        hashes = entry["sha256"]
        require(type(hashes) is dict and "SKILL.md" in hashes
                and all(safe_relative(path) and matches(digest, _SHA)
                        for path, digest in hashes.items()))
    project_hashes = {}
    for name, entry in project.items():
        exact(entry, {"name", "sha256"})
        hashes = exact(entry["sha256"], {"SKILL.md"})
        require(matches(hashes["SKILL.md"], _SHA))
        project_hashes[name] = hashes["SKILL.md"]
    return project_hashes


def check_source(root: pathlib.Path, skill: dict, digest: str) -> None:
    name = skill["id"]
    directory = f"{SKILLS_DIR}/{name}"
    path = f"{directory}/SKILL.md"
    require(skill["path"] == path and skill["source"] == "project")
    # Validate canonical path and contents without opening any unlisted file.
    require({p.name for p in checked_path(root, directory, directory=True).iterdir()}
            == {"SKILL.md"})
    data = read_local(root, path)
    require(hashlib.sha256(data).hexdigest() == digest)
    lines = data.decode("utf-8").splitlines()
    require(len(lines) >= 5 and lines[0] == "---" and lines[1] == f"name: {name}"
            and lines[2].startswith("description: ") and lines[3] == "---"
            and 0 < len(lines[2][len("description: "):].strip()) <= 300
            and bool("\n".join(lines[4:]).strip()))


def check_graph(skills: dict) -> dict[str, tuple[str, ...]]:
    resolved: dict[str, tuple[str, ...]] = {}
    visiting: set[str] = set()

    def visit(name: str) -> tuple[str, ...]:
        require(name in skills and name not in visiting)
        if name in resolved:
            return resolved[name]
        visiting.add(name)
        deps = skills[name]["requires"]
        require(type(deps) is list and all(matches(dep, _ID) for dep in deps))
        require(len(set(deps)) == len(deps))
        order = []
        for dep in sorted(deps):
            for child in visit(dep):
                if child not in order:
                    order.append(child)
        order.append(name)
        visiting.remove(name)
        resolved[name] = tuple(order)
        return resolved[name]

    for name in sorted(skills):
        visit(name)
    return resolved


def check_evidence(root: pathlib.Path) -> None:
    # Allowlisted manifests, never a path chosen by a candidate or supplied by the CLI.
    py = tomllib.loads(read_local(root, "backend/pyproject.toml").decode("utf-8"))
    project = py["project"]
    require(type(project) is dict
            and type(project.get("requires-python")) is str
            and re.fullmatch(r"[0-9<>=!~., ]+", project["requires-python"]) is not None
            and re.search(r"[0-9]", project["requires-python"]) is not None)
    deps = project.get("dependencies")
    require(type(deps) is list and all(type(dep) is str for dep in deps)
            and any(re.match(r"^fastapi(?:[<>=!~]|$)", dep, re.IGNORECASE) for dep in deps))
    web = read_json(root, "frontend/package.json")
    require(type(web) is dict)
    prod, dev = web.get("dependencies"), web.get("devDependencies")
    version = re.compile(r"[0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?\Z")
    require(type(prod) is dict and type(dev) is dict
            and matches(prod.get("react"), version)
            and matches(dev.get("typescript"), version)
            and matches(dev.get("vite"), version))


def validate_catalog(root: pathlib.Path, profile: str) -> tuple[str, ...]:
    """Return one explicit composition or raise a fixed diagnostic.

    The allowlist and lock must be reviewed together in Git. Matching hashes
    do not make arbitrary instructions or a modified trust root authorized.
    """
    try:
        require(type(profile) is str and profile in PROFILE_SPECS)
        root = pathlib.Path(root)
        catalog = exact(read_json(root, CATALOG), {"version", "skills", "profiles", "candidates"})
        require(type(catalog["version"]) is int and catalog["version"] == 1)
        skills = ids(items(catalog["skills"]), "id")
        profiles = ids(items(catalog["profiles"]), "id")
        candidates = ids(items(catalog["candidates"]), "id")
        require(set(skills) == set(FAMILIES) and set(profiles) == set(PROFILE_SPECS)
                and not (candidates.keys() & (skills.keys() | profiles.keys())))
        for name, entry in skills.items():
            exact(entry, {"id", "family", "source", "path", "requires"})
            require(entry["family"] == FAMILIES[name] and entry["source"] == "project"
                    and entry["path"] == f"{SKILLS_DIR}/{name}/SKILL.md")
        for entry in candidates.values():
            exact(entry, {"id", "family", "status"})
            require(entry["family"] in ("mobile", "backend", "web")
                    and entry["status"] == "planned")
        resolved = check_graph(skills)
        for name, entry in profiles.items():
            exact(entry, {"id", "stack", "root", "evidence"})
            stack, skill, evidence, expected_order = PROFILE_SPECS[name]
            require(entry["stack"] == stack and entry["root"] == skill
                    and entry["evidence"] == evidence and resolved[skill] == expected_order)
        hashes = check_lock(root)
        require({p.name for p in checked_path(root, SKILLS_DIR, directory=True).iterdir()}
                == set(FAMILIES))
        for name, skill in skills.items():
            check_source(root, skill, hashes[name])
        check_evidence(root)
        return resolved[PROFILE_SPECS[profile][1]]
    except (ValueError, TypeError, KeyError, OSError, RecursionError):
        raise CatalogError(ERROR) from None


def main(argv: list[str]) -> int:
    if len(argv) != 2 or argv[0] != "--profile":
        print(ERROR, file=sys.stderr)
        return 1
    try:
        profile = validate_catalog(pathlib.Path(__file__).resolve().parents[2], argv[1])
    except CatalogError:
        print(ERROR, file=sys.stderr)
        return 1
    print("PASS: local project skill metadata and composition; no skill executed")
    for name in profile:
        print(name)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
