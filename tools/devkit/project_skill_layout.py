"""Canonical first-party skill source layout shared by the offline verifier and bootstrap.

Trusted checkout only, not a sandbox against concurrent filesystem changes.
No network, execution or materialization of skill content.
"""
from __future__ import annotations

import hashlib
import pathlib
import re
import stat

PROJECT_PATHS = {
    "architecture-guardian": "core/architecture-guardian",
    "bdd-tdd-qa": "core/bdd-tdd-qa",
    "engineering-loop": "core/engineering-loop",
    "python-core": "languages/python-core",
    "fastapi-backend": "backend/fastapi",
    "typescript-core": "languages/typescript-core",
    "react-vite-frontend": "web/react-vite",
}
MAX_PROJECT_BYTES = 1024 * 1024
ERROR = "Invalid project skill source"
_SHA = re.compile(r"[a-f0-9]{64}\Z")


class ProjectLayoutError(ValueError):
    """Safe fixed source diagnostic without echoing untrusted metadata."""


def require(condition: bool) -> None:
    if not condition:
        raise ProjectLayoutError(ERROR)


def check_entry(entry: dict) -> str:
    require(type(entry) is dict and set(entry) == {"name", "path", "sha256"})
    name = entry["name"]
    require(type(name) is str and name in PROJECT_PATHS)
    require(type(entry["path"]) is str and entry["path"] == PROJECT_PATHS[name])
    hashes = entry["sha256"]
    require(type(hashes) is dict and set(hashes) == {"SKILL.md"})
    digest = hashes["SKILL.md"]
    require(type(digest) is str and _SHA.fullmatch(digest) is not None)
    return name


def validate_project_entries(entries: list, upstream_names) -> dict:
    """Explicit project path; old IDs, duplicate paths/names, collisions fail closed."""
    require(type(entries) is list)
    project = {}
    paths = set()
    for entry in entries:
        name = check_entry(entry)
        require(name not in project and entry["path"] not in paths
                and name not in upstream_names)
        project[name] = entry
        paths.add(entry["path"])
    require(set(project) == set(PROJECT_PATHS))
    return project


def directory(path: pathlib.Path) -> pathlib.Path:
    # lstat, not is_dir: never accept a symlink as a source directory.
    require(stat.S_ISDIR(path.lstat().st_mode))
    return path


def validate_source_tree(base: pathlib.Path) -> None:
    """Exact group/skill/file set, including extra or empty directories."""
    try:
        root = directory(directory(base) / "skills")
        groups: dict[str, set[str]] = {}
        for rel in PROJECT_PATHS.values():
            group, leaf = rel.split("/")
            groups.setdefault(group, set()).add(leaf)
        require({p.name for p in root.iterdir()} == set(groups))
        for group, leaves in groups.items():
            parent = directory(root / group)
            require({p.name for p in parent.iterdir()} == leaves)
            for leaf in leaves:
                skill = directory(parent / leaf)
                require({p.name for p in skill.iterdir()} == {"SKILL.md"})
                require(stat.S_ISREG((skill / "SKILL.md").lstat().st_mode))
    except (OSError, ValueError, TypeError):
        raise ProjectLayoutError(ERROR) from None


def read_project_source(base: pathlib.Path, entry: dict, relative: str) -> bytes:
    """Read only explicit approved local source, verify content before returning."""
    try:
        name = check_entry(entry)
        require(relative == "SKILL.md")
        group, leaf = PROJECT_PATHS[name].split("/")
        root = directory(directory(base) / "skills")
        skill = directory(directory(root / group) / leaf)
        require({p.name for p in skill.iterdir()} == {"SKILL.md"})
        path = skill / "SKILL.md"
        require(stat.S_ISREG(path.lstat().st_mode))
        with path.open("rb") as handle:
            data = handle.read(MAX_PROJECT_BYTES + 1)
        require(len(data) <= MAX_PROJECT_BYTES)
        require(hashlib.sha256(data).hexdigest() == entry["sha256"]["SKILL.md"])
        lines = data.decode("utf-8").splitlines()
        require(len(lines) >= 5 and lines[0] == "---" and lines[1] == f"name: {name}"
                and lines[2].startswith("description: ") and lines[3] == "---"
                and 0 < len(lines[2][len("description: "):].strip()) <= 300
                and bool("\n".join(lines[4:]).strip()))
        return data
    except (OSError, ValueError, TypeError, KeyError):
        raise ProjectLayoutError(ERROR) from None
