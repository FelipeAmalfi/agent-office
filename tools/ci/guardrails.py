#!/usr/bin/env python3
"""Deterministic CI-only checks. No application imports or calls, no secret values in diagnostics."""
from __future__ import annotations

import argparse
import ast
import hashlib
import json
import os
import posixpath
import re
import subprocess
import sys
import tomllib
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import yaml
from jsonschema import Draft202012Validator
from jsonschema.exceptions import SchemaError

SCHEMA_SHA256 = "d0a3955182364c7b5fdebfd0583ecad259a870b4a2fe86a1b0fe8785f8224fed"
MAX_TEXT = 8 * 1024 * 1024
SHA = re.compile(r"^[0-9a-fA-F]{40}$")
SEMVER = re.compile(r"^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$")
HTTP_METHODS = {"get", "put", "post", "delete", "options", "head", "patch", "trace"}
PY_MANIFESTS = {"pyproject.toml", "uv.lock", "requirements.txt", "Pipfile", "Pipfile.lock", "poetry.lock"}
JS_MANIFESTS = {"package.json", "package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb"}
SENSITIVE_FILE = re.compile(
    r"^(?:\.netrc|\.pypirc|\.git-credentials|auth\.json|tokens?\.json|"
    r"credentials(?:\.[A-Za-z0-9_-]+)?\.json|credentials\.json|"
    r"service[-_]account(?:[-_].*)?\.json|id_(?:rsa|ed25519|ecdsa|dsa)|"
    r"settings\.local\.json|config\.local\.toml|\.gitleaksignore|\.gitleaks\.toml|osv-scanner\.toml)$",
    re.I,
)
SENSITIVE_EXT = {".pem", ".key", ".p12", ".pfx", ".jks", ".db", ".sqlite", ".sqlite3", ".dump", ".log", ".bak"}
PLACEHOLDER_ENV = {".env.example", ".env.sample", ".env.template"}
PRIVATE_KEY = re.compile(r"-{5}BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-{5}")
CPF = re.compile(r"(?<!\d)(\d{3})\.(\d{3})\.(\d{3})-(\d{2})(?!\d)")
EMAIL_FIELD = re.compile(r"""(?im)^\s*["']?(?:personal_email|email_address|email|e-mail)["']?\s*[:=]\s*["']?([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})""")
AUTH_HEADER = re.compile(r"(?im)^\s*(?:authorization\s*:\s*bearer\s+)[a-z0-9._~+/=-]{20,}")
PRIVATE_RECORD_FILE = re.compile(r"(?i)(?:^|[-_])(?:backup|dump|customer[-_]export|personal[-_]data|credentials|private[-_]key)(?:[-_.]|$)")
TEXT_EXT = {
    ".py", ".js", ".jsx", ".cjs", ".mjs", ".ts", ".tsx", ".json", ".yml", ".yaml",
    ".toml", ".md", ".txt", ".csv", ".sql", ".html", ".css", ".xml", ".ini", ".cfg",
}
# URL examples are limited to reserved test domains when private-data fields are used.
RESERVED_EMAIL = {"example.com", "example.net", "example.org", "localhost"}


class DuplicateLoader(yaml.SafeLoader):
    pass


def mapping(loader: yaml.SafeLoader, node: yaml.Node, deep: bool = False) -> dict:
    loader.flatten_mapping(node)
    result = {}
    for key_node, value_node in node.value:
        key = loader.construct_object(key_node, deep=deep)
        if key in result:
            raise yaml.YAMLError("duplicate mapping key")
        result[key] = loader.construct_object(value_node, deep=deep)
    return result


DuplicateLoader.add_constructor(yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG, mapping)
# YAML 1.2-like booleans: GitHub's "on" key is not YAML 1.1 true.
DuplicateLoader.yaml_implicit_resolvers = {
    k: [(tag, rx) for tag, rx in entries if tag != "tag:yaml.org,2002:bool"]
    for k, entries in yaml.SafeLoader.yaml_implicit_resolvers.items()
}
DuplicateLoader.add_implicit_resolver("tag:yaml.org,2002:bool", re.compile(r"^(?:true|false)$", re.I), list("tTfF"))


def load_yaml(text: str) -> Any:
    return yaml.load(text, Loader=DuplicateLoader)


def reject_duplicate_json(pairs: list[tuple[str, Any]]) -> dict:
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate JSON key")
        result[key] = value
    return result


def load_json(text: str) -> Any:
    return json.loads(text, object_pairs_hook=reject_duplicate_json)


def git_paths(root: Path) -> list[str]:
    data = subprocess.check_output(["git", "ls-files", "-z"], cwd=root)
    return sorted(set(os.fsdecode(p) for p in data.split(b"\0") if p))


def snapshot(root: Path) -> tuple[dict[str, str], list[str], list[tuple[str, str]]]:
    files, paths, errors = {}, git_paths(root), []
    resolved = root.resolve()
    for name in paths:
        path = root / name
        if path.is_symlink() or not path.resolve().is_relative_to(resolved):
            errors.append((name, "symlink or path outside checkout is not permitted"))
            continue
        if not path.is_file():
            errors.append((name, "tracked entry is not a regular file"))
            continue
        if path.suffix.lower() not in TEXT_EXT and path.name not in {
            "uv.lock", ".gitignore", ".npmrc", ".nvmrc", *PLACEHOLDER_ENV
        } and not path.name.lower().startswith(".env"):
            continue
        if path.stat().st_size > MAX_TEXT:
            errors.append((name, "tracked text exceeds check limit; review required"))
            continue
        try:
            files[name] = path.read_text(encoding="utf-8")
        except (UnicodeError, OSError):
            errors.append((name, "tracked text could not be read safely"))
    return files, paths, errors


def contract_errors(data: Any, schema: dict) -> list[str]:
    if not isinstance(data, dict):
        return ["OpenAPI root must be an object"]
    errors = []
    if not isinstance(data.get("openapi"), str) or not re.fullmatch(r"3\.1\.\d+", data["openapi"]):
        errors.append("contract must declare an OpenAPI 3.1 patch version")
    info = data.get("info")
    if not isinstance(info, dict) or not isinstance(info.get("version"), str) or not SEMVER.fullmatch(info["version"]):
        errors.append("info.version must be semantic version")
    paths = data.get("paths")
    if not isinstance(paths, dict) or not paths:
        errors.append("paths must declare at least one route")
        paths = {}
    for err in Draft202012Validator(schema).iter_errors(data):
        # Report rule/structural depth only; JSONSchema messages can echo data.
        errors.append(f"official OAS schema rejected keyword {err.validator!s} at depth {len(err.absolute_path)}")
    op_ids = set()
    for name, path in paths.items():
        if not isinstance(name, str) or not name.startswith("/") or "?" in name or "#" in name or "//" in name:
            errors.append("invalid API path")
        if not isinstance(path, dict):
            continue
        for method, operation in path.items():
            if method not in HTTP_METHODS or not isinstance(operation, dict):
                continue
            op_id = operation.get("operationId")
            if not isinstance(op_id, str) or not op_id.strip():
                errors.append("operationId required for each declared operation")
            elif op_id in op_ids:
                errors.append("duplicate operationId")
            else:
                op_ids.add(op_id)
            params = path.get("parameters", []) + operation.get("parameters", []) if isinstance(path.get("parameters", []), list) and isinstance(operation.get("parameters", []), list) else []
            defined = set()
            for item in params:
                if isinstance(item, dict) and "$ref" in item:
                    try:
                        item = resolve_pointer(data, item["$ref"])
                    except (TypeError, ValueError, KeyError, IndexError):
                        continue
                if isinstance(item, dict) and item.get("in") == "path" and item.get("required") is True:
                    defined.add(item.get("name"))
            if isinstance(name, str) and set(re.findall(r"\{([^{}]+)\}", name)) != defined:
                errors.append("path template and required path parameters disagree")
    stack = [data]
    while stack:
        node = stack.pop()
        if isinstance(node, dict):
            if "$ref" in node:
                try:
                    resolve_pointer(data, node["$ref"])
                except (TypeError, ValueError, KeyError, IndexError):
                    errors.append("invalid or external reference; local JSON pointers only")
            stack.extend(node.values())
        elif isinstance(node, list):
            stack.extend(node)
    # OAS schema itself does not validate Schema Objects; check standard JSONSchema
    # metaschema syntax for explicit schemas, without resolving instance refs/network.
    components = data.get("components", {}) if isinstance(data.get("components", {}), dict) else {}
    schemas = components.get("schemas", {}) if isinstance(components.get("schemas", {}), dict) else {}
    for schema_obj in schemas.values():
        try:
            Draft202012Validator.check_schema(schema_obj)
        except (TypeError, ValueError, SchemaError):
            errors.append("component Schema Object failed Draft 2020-12 meta-schema check")
    return errors


def resolve_pointer(data: Any, ref: str) -> Any:
    if not isinstance(ref, str) or not ref.startswith("#/"):
        raise ValueError("local reference only")
    current = data
    for raw in ref[2:].split("/"):
        key = raw.replace("~1", "/").replace("~0", "~")
        if isinstance(current, list):
            if not key.isdigit():
                raise ValueError("invalid list index")
            current = current[int(key)]
        elif isinstance(current, dict):
            current = current[key]
        else:
            raise ValueError("invalid reference")
    return current


def path_crosses(path: str, value: str, forbidden: str) -> bool:
    value = value.replace("\\", "/")
    if re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*://", value):
        return False  # network URL is not a code import/path
    if re.match(rf"^(?:@|/)?{forbidden}(?:/|$)", value):
        return True
    if value.startswith("."):
        return any(posixpath.normpath(posixpath.join(base, value)).split("/")[0] == forbidden for base in (posixpath.dirname(path), path.split("/")[0]))
    return False


def python_boundary(path: str, source: str) -> list[tuple[str, str]]:
    errors = []
    try:
        tree = ast.parse(source)
    except SyntaxError:
        return [(path, "Python source could not be parsed")]
    for node in ast.walk(tree):
        mods = []
        if isinstance(node, ast.Import):
            mods = [x.name for x in node.names]
        elif isinstance(node, ast.ImportFrom):
            mods = [node.module or ""]
            if node.level >= 2 and not node.module:
                mods.extend(x.name for x in node.names)
        if any(m.split(".")[0] == "frontend" for m in mods):
            errors.append((path, "backend imports frontend module"))
        if isinstance(node, ast.Call) and node.args and isinstance(node.args[0], ast.Constant) and isinstance(node.args[0].value, str):
            func = node.func
            name = func.id if isinstance(func, ast.Name) else func.attr if isinstance(func, ast.Attribute) else ""
            value = node.args[0].value
            if name in {"import_module", "__import__"} and value.split(".")[0] == "frontend":
                errors.append((path, "backend dynamically imports frontend module"))
            if name in {"open", "Path", "read_text", "read_bytes"} and path_crosses(path, value, "frontend"):
                errors.append((path, "backend directly references frontend resource"))
    return errors


WORKSPACE_CHILDREN = {"frontend": "agent-office-frontend", "design-system": "@agent-office/design-system"}
WORKSPACE_LINKS = {f"node_modules/{name}": path for path, name in WORKSPACE_CHILDREN.items()}
NPM_FIELDS = ("name", "version", "dependencies", "devDependencies", "optionalDependencies", "peerDependencies")


def workspace_manifest_valid(files: dict[str, str], names: set[str]) -> bool:
    if not {"package.json", "package-lock.json", *(f"{p}/package.json" for p in WORKSPACE_CHILDREN)} <= names:
        return False
    if {"frontend/package-lock.json", "design-system/package-lock.json", "design-system/.npmrc"} & names:
        return False
    try:
        root = load_json(files["package.json"])
        return (set(root) == {"name", "version", "private", "workspaces"}
                and root["name"] == "agent-office-workspace" and root["private"] is True
                and isinstance(root["version"], str) and SEMVER.fullmatch(root["version"]) is not None
                and root["workspaces"] == list(WORKSPACE_CHILDREN))
    except (KeyError, TypeError, ValueError, AttributeError):
        return False


def architecture_errors(files: dict[str, str], paths: list[str]) -> list[tuple[str, str]]:
    errors = []
    workspace = workspace_manifest_valid(files, set(paths))
    for path in paths:
        parts = path.split("/")
        if len(parts) == 1 and parts[-1] in PY_MANIFESTS | JS_MANIFESTS and not (workspace and path in {"package.json", "package-lock.json"}):
            errors.append((path, "application manifest/lock belongs to its application, not repository root"))
        if len(parts) >= 2:
            if parts[0] == "backend" and parts[-1] in JS_MANIFESTS:
                errors.append((path, "JS manifest/lock inside backend"))
            if parts[0] in {"frontend", "design-system"} and parts[-1] in PY_MANIFESTS:
                errors.append((path, "Python manifest/lock inside JS workspace"))
        if path.startswith("backend/") and path.endswith(".py") and path in files:
            errors.extend(python_boundary(path, files[path]))
    return errors


def valid_cpf(value: str) -> bool:
    nums = [int(x) for x in value]
    if len(set(nums)) <= 1:
        return False
    return all((sum(nums[i] * (length + 1 - i) for i in range(length)) * 10 % 11) % 10 == nums[length] for length in (9, 10))


def safe_email(address: str) -> bool:
    domain = address.rsplit("@", 1)[-1].lower()
    return domain in RESERVED_EMAIL or domain.endswith((".example", ".test", ".invalid", ".localhost"))


def sensitive_path(path: str) -> bool:
    p = Path(path)
    n = p.name.lower()
    if n.startswith(".env") and (n in {".env", ".envrc"} or n.startswith(".env.")) and n not in PLACEHOLDER_ENV:
        return True
    if SENSITIVE_FILE.fullmatch(n) or p.suffix.lower() in SENSITIVE_EXT:
        return True
    if p.suffix.lower() in {".csv", ".json", ".sql", ".zip", ".gz", ".txt"} and PRIVATE_RECORD_FILE.search(n):
        return True
    if any(part.lower() in {"dumps", "backups", "credentials", "private-keys", "real-logs", ".aws", ".ssh"} for part in p.parts[:-1]):
        return True
    return False


def workflow_errors(path: str, data: Any) -> list[tuple[str, str]]:
    errors = []
    if not isinstance(data, dict):
        return [(path, "workflow root must be a mapping")]
    trigger = data.get("on")
    triggers = {trigger} if isinstance(trigger, str) else set(trigger) if isinstance(trigger, (list, dict)) else set()
    if not triggers or "pull_request_target" in triggers or "workflow_run" in triggers:
        errors.append((path, "missing trigger or privileged pull_request_target/workflow_run is prohibited"))
    permissions = data.get("permissions")
    if not isinstance(permissions, dict) or any(v not in {"none", "read"} for v in permissions.values()):
        errors.append((path, "workflow must declare read-only least-privilege permissions"))
    jobs = data.get("jobs")
    if not isinstance(jobs, dict):
        return errors + [(path, "workflow jobs must be a mapping")]

    def pinned(uses: str) -> bool:
        if uses.startswith("./"):
            return "/../" not in uses and not uses.endswith("/..")  # same reviewed checkout
        if uses.startswith("docker://"):
            return re.search(r"@sha256:[0-9a-f]{64}$", uses) is not None
        return "@" in uses and SHA.fullmatch(uses.rsplit("@", 1)[-1]) is not None

    def inspect(node: Any) -> None:
        if isinstance(node, dict):
            if "permissions" in node:
                p = node["permissions"]
                if not isinstance(p, dict) or any(v not in {"read", "none"} for v in p.values()):
                    errors.append((path, "job or step widens token permissions"))
            if "secrets" in node:
                errors.append((path, "secret forwarding is prohibited in repository CI"))
            if "uses" in node:
                uses = node["uses"]
                if not isinstance(uses, str) or not pinned(uses):
                    errors.append((path, "action, image or reusable workflow is not immutable SHA-pinned"))
                if isinstance(uses, str) and uses.startswith("actions/checkout@"):
                    with_values = node.get("with", {})
                    if not isinstance(with_values, dict) or with_values.get("persist-credentials") is not False:
                        errors.append((path, "checkout must disable persisted credentials"))
            if "run" in node and isinstance(node["run"], str):
                script = node["run"]
                if re.search(r"(?:curl|wget)[^\n|]*\|\s*(?:bash|sh|zsh)\b|@latest\b", script, re.I):
                    errors.append((path, "unpinned executable download/pipe-to-shell"))
                if "${{" in script:
                    errors.append((path, "GitHub expression interpolation in shell scripts is forbidden; use environment or event JSON"))
            for value in node.values():
                inspect(value)
        elif isinstance(node, list):
            for value in node:
                inspect(value)
        elif isinstance(node, str) and re.search(r"\$\{\{[^}]*\bsecrets\s*[.\[]", node, re.I):
            errors.append((path, "secret interpolation is prohibited in repository CI"))
    inspect(data)
    return errors


def security_errors(files: dict[str, str], paths: list[str]) -> list[tuple[str, str]]:
    errors = []
    for path in paths:
        if sensitive_path(path):
            errors.append((path, "sensitive/local/ignore file not allowed in public repository"))
    for path, data in files.items():
        if PRIVATE_KEY.search(data):
            errors.append((path, "private key material pattern"))
        if AUTH_HEADER.search(data):
            errors.append((path, "literal authorization credential pattern"))
        if any(valid_cpf("".join(m.groups())) for m in CPF.finditer(data)):
            errors.append((path, "possible private national identifier pattern"))
        if any(not safe_email(m.group(1)) for m in EMAIL_FIELD.finditer(data)):
            errors.append((path, "non-placeholder address in a personal-data field"))
        if path.startswith(".github/workflows/") and path.endswith((".yml", ".yaml")):
            try:
                errors.extend(workflow_errors(path, load_yaml(data)))
            except (yaml.YAMLError, TypeError, ValueError):
                errors.append((path, "workflow YAML cannot be safely parsed"))
    return errors


def repository_identity(repo: Any) -> tuple[int, str] | None:
    """Identify a repository from GitHub event metadata, not a branch label."""
    if not isinstance(repo, dict):
        return None
    repo_id, name = repo.get("id"), repo.get("full_name")
    if type(repo_id) is not int or repo_id <= 0:
        return None
    if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", name):
        return None
    return repo_id, name.casefold()


def route_error(event: Any) -> str | None:
    if not isinstance(event, dict) or not isinstance(event.get("pull_request"), dict):
        return "pull_request event required"
    pr = event["pull_request"]
    try:
        head, base = pr["head"]["ref"], pr["base"]["ref"]
    except (KeyError, TypeError):
        return "missing PR source/target"
    if not isinstance(head, str) or not isinstance(base, str):
        return "invalid PR branch metadata"
    if head == "main":
        if base != "develop":
            return "main backmerge must target develop"
        expected = repository_identity(event.get("repository"))
        if expected is None or any(
            repository_identity(pr[side].get("repo")) != expected for side in ("head", "base")
        ):
            return "main backmerge requires matching source, target and event repository identities"
        # The actual merge method is selected later; this gate only checks the route.
        return None
    if re.fullmatch(r"(?:feat|fix|docs|chore|test|refactor)/AO-\d+-[a-z0-9]+(?:-[a-z0-9]+)+", head):
        return None if base == "develop" else "task branches must target develop"
    if re.fullmatch(r"release/\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?", head):
        return None if base == "main" else "release branches must target main"
    if re.fullmatch(r"hotfix/AO-\d+-[a-z0-9]+(?:-[a-z0-9]+)+", head):
        return None if base == "main" else "hotfix branches must target main"
    return "branch not allowed by project Git Flow"


def approved_url(value: Any, host: str, prefix: str = "/") -> bool:
    if not isinstance(value, str):
        return False
    try:
        u = urlsplit(value)
        return (u.scheme == "https" and u.hostname == host and u.port in (None, 443)
                and not u.username and not u.password and not u.query and not u.fragment and u.path.startswith(prefix))
    except ValueError:
        return False


def workspace_dependency_errors(files: dict[str, str], names: set[str]) -> list[tuple[str, str]]:
    lock = "package-lock.json"
    errors = []
    if not workspace_manifest_valid(files, names):
        return [(lock, "workspace root or paired manifests are invalid")]
    try:
        root, data = load_json(files["package.json"]), load_json(files[lock])
        packages = data["packages"]
        recorded = packages[""]
        if (data.get("lockfileVersion") != 3 or recorded.get("workspaces") != root["workspaces"]
                or any(recorded.get(f) != root.get(f) for f in NPM_FIELDS)
                or set(recorded) - {"name", "version", "workspaces", "private"}):
            errors.append((lock, "workspace lock root mismatch"))
        for path, name in WORKSPACE_CHILDREN.items():
            child = load_json(files[f"{path}/package.json"])
            entry = packages[path]
            if (child.get("name") != name or child.get("private") is not True
                    or not isinstance(child.get("version"), str) or not SEMVER.fullmatch(child["version"])
                    or any(entry.get(f) != child.get(f) for f in NPM_FIELDS)
                    or entry.get("link") or entry.get("resolved") or entry.get("integrity")
                    or child.get("workspaces")):
                errors.append((lock, "workspace child manifest/lock mismatch"))
        frontend = load_json(files["frontend/package.json"])
        design = load_json(files["design-system/package.json"])
        internal_name = WORKSPACE_CHILDREN["design-system"]
        internal_versions = [frontend.get(field, {})[internal_name] for field in ("dependencies", "devDependencies")
                             if internal_name in frontend.get(field, {})]
        if (internal_versions != [design["version"]]
                or any(internal_name in frontend.get(field, {}) for field in ("optionalDependencies", "peerDependencies"))
                or design.get("peerDependencies") != {"react": frontend.get("dependencies", {}).get("react")}
                or design.get("dependencies") or design.get("optionalDependencies")):
            errors.append((lock, "workspace internal version or design-system peer/runtime dependency mismatch"))
        for link, path in WORKSPACE_LINKS.items():
            entry = packages.get(link)
            if not isinstance(entry, dict) or set(entry) != {"resolved", "link"} or entry["link"] is not True or entry["resolved"] != path:
                errors.append((lock, "missing or invalid exact internal workspace link"))
        for name, pkg in packages.items():
            if name in {"", *WORKSPACE_CHILDREN, *WORKSPACE_LINKS}:
                continue
            if not re.fullmatch(r"(?:node_modules/(?:@[A-Za-z0-9_.-]+/)?[A-Za-z0-9_.-]+)(?:/node_modules/(?:@[A-Za-z0-9_.-]+/)?[A-Za-z0-9_.-]+)*", name) or any(part in {".", ".."} for part in name.split("/")):
                errors.append((lock, "unexpected workspace lock path"))
            if pkg.get("link") or not approved_url(pkg.get("resolved"), "registry.npmjs.org"):
                errors.append((lock, "npm dependency source is not approved registry"))
            if not isinstance(pkg.get("version"), str) or not SEMVER.fullmatch(pkg["version"]):
                errors.append((lock, "npm dependency lacks an exact version"))
            if not re.fullmatch(r"sha(?:256|384|512)-[A-Za-z0-9+/]+={0,2}", pkg.get("integrity", "")):
                errors.append((lock, "npm dependency lacks integrity pin"))
    except (KeyError, TypeError, ValueError, AttributeError):
        errors.append((lock, "workspace manifest or lockfile could not be parsed safely"))
    return errors


def dependency_errors(files: dict[str, str], paths: list[str]) -> tuple[list[tuple[str, str]], list[str]]:
    errors, states = [], []
    names = set(paths)
    workspace = bool({"package.json", "package-lock.json"} & names) or any(path.startswith("design-system/") for path in names)
    for app, manifest, lock in [
        ("backend", "backend/pyproject.toml", "backend/uv.lock"),
        ("frontend", "frontend/package.json", "frontend/package-lock.json"),
    ]:
        if app == "frontend" and workspace:
            errors.extend(workspace_dependency_errors(files, names))
            states.append("frontend/design-system: workspace lock policy checked; OSV scan required")
            continue
        if manifest not in names and lock not in names:
            states.append(f"{app}: NOT APPLICABLE (no application manifest or lockfile)")
            continue
        if manifest not in files or lock not in files:
            errors.append((app, "application manifest and committed lockfile must both exist"))
            continue
        try:
            if app == "backend":
                project = tomllib.loads(files[manifest])["project"]
                packages = tomllib.loads(files[lock])["package"]
                root = [p for p in packages if p.get("source") in ({"virtual": "."}, {"editable": "."})]
                if len(root) != 1 or root[0].get("name") != project.get("name") or root[0].get("version") != project.get("version"):
                    errors.append((lock, "lock root does not match project name/version"))
                for pkg in packages:
                    if pkg in root:
                        continue
                    source = pkg.get("source", {})
                    if source != {"registry": "https://pypi.org/simple"}:
                        errors.append((lock, "dependency source is not the approved PyPI registry"))
                    if not isinstance(pkg.get("version"), str) or not re.fullmatch(r"[0-9][0-9A-Za-z.!+_-]*", pkg["version"]):
                        errors.append((lock, "dependency does not have an exact recorded version"))
                    artifacts = [pkg["sdist"]] if "sdist" in pkg else []
                    artifacts.extend(pkg.get("wheels", []))
                    if not artifacts:
                        errors.append((lock, "registry dependency lacks hashed artifacts"))
                    for a in artifacts:
                        if not approved_url(a.get("url"), "files.pythonhosted.org", "/packages/") or not re.fullmatch(r"sha256:[0-9a-f]{64}", a.get("hash", "")):
                            errors.append((lock, "dependency artifact registry/hash is invalid"))
            else:
                package, data = load_json(files[manifest]), load_json(files[lock])
                packages = data["packages"]
                root = packages[""]
                if data.get("lockfileVersion") not in {2, 3} or any(root.get(f) != package.get(f) for f in ("name", "version", "dependencies", "devDependencies", "optionalDependencies", "peerDependencies")):
                    errors.append((lock, "npm lock root/declared dependencies do not match manifest"))
                for name, pkg in packages.items():
                    if not name:
                        continue
                    if pkg.get("link") or not approved_url(pkg.get("resolved"), "registry.npmjs.org"):
                        errors.append((lock, "npm dependency source is not approved registry"))
                    if not isinstance(pkg.get("version"), str) or not SEMVER.fullmatch(pkg["version"]):
                        errors.append((lock, "npm dependency lacks an exact version"))
                    if not re.fullmatch(r"sha(?:256|384|512)-[A-Za-z0-9+/]+={0,2}", pkg.get("integrity", "")):
                        errors.append((lock, "npm dependency lacks integrity pin"))
            states.append(f"{app}: lockfile policy checked; OSV scan required")
        except (KeyError, TypeError, ValueError, AttributeError):
            errors.append((lock, "manifest or lockfile could not be parsed safely"))
    if ".npmrc" in files or "frontend/.npmrc" in files:
        for path in (".npmrc", "frontend/.npmrc"):
            for line in files.get(path, "").splitlines():
                if re.match(r"\s*(?:@[^:]+:)?registry\s*=", line, re.I):
                    value = line.split("=", 1)[1].strip()
                    if not approved_url(value, "registry.npmjs.org"):
                        errors.append((path, "npm registry override is not approved"))
                if re.search(r"_auth|password|token", line, re.I) and "=" in line and not line.lstrip().startswith(("#", ";")):
                    errors.append((path, "npm authentication configuration must not be committed"))
    req = files.get("tools/ci/requirements.txt")
    if not req:
        errors.append(("tools/ci/requirements.txt", "CI dependency lock absent"))
    else:
        for line in req.splitlines():
            if line.strip() and not line.lstrip().startswith("#") and not re.fullmatch(r"[A-Za-z0-9_.-]+==[A-Za-z0-9_.+-]+ --hash=sha256:[0-9a-f]{64}", line.strip()):
                errors.append(("tools/ci/requirements.txt", "CI dependency must be version and SHA256 pinned"))
    return errors, states


def display(path: str) -> str:
    # Never echo matched values or arbitrary control characters to a workflow log.
    return "path-digest:" + hashlib.sha256(path.encode("utf-8", errors="surrogatepass")).hexdigest()[:20]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("gate", choices=["contracts", "architecture", "security", "dependencies", "git-flow"])
    parser.add_argument("--schema", type=Path)
    parser.add_argument("--root", type=Path, default=Path.cwd())
    parser.add_argument("--event", type=Path)
    args = parser.parse_args()
    if args.gate == "git-flow":
        try:
            event = load_json((args.event or Path(os.environ["GITHUB_EVENT_PATH"])).read_text(encoding="utf-8"))
            failure = route_error(event)
        except Exception:
            failure = "could not read trusted GitHub event JSON"
        if failure:
            print("FAIL:", failure)
            return 1
        print("PASS: PR branch category and target conform to Git Flow")
        return 0
    try:
        files, paths, errors = snapshot(args.root)
        if args.gate == "contracts":
            if not args.schema or "contracts/openapi.yaml" not in files:
                errors.append(("contracts/openapi.yaml", "canonical contract or official schema absent"))
            else:
                raw = args.schema.read_bytes()
                if hashlib.sha256(raw).hexdigest() != SCHEMA_SHA256:
                    errors.append(("contracts/openapi.yaml", "official OpenAPI schema digest mismatch"))
                else:
                    data = load_yaml(files["contracts/openapi.yaml"])
                    errors.extend(("contracts/openapi.yaml", e) for e in contract_errors(data, load_json(raw.decode("utf-8"))))
        elif args.gate == "architecture":
            errors.extend(architecture_errors(files, paths))
        elif args.gate == "security":
            errors.extend(security_errors(files, paths))
        else:
            found, states = dependency_errors(files, paths)
            errors.extend(found)
            for state in states:
                print(state)
    except Exception:  # Never expose traceback or arbitrary validation input.
        print("FAIL: guardrail could not safely inspect repository or contract")
        return 1
    for path, reason in sorted(set(errors)):
        print(f"FAIL {display(path)}: {reason}")
    if errors:
        print(f"Gate failed ({len(set(errors))} redacted findings)")
        return 1
    print("PASS: deterministic", args.gate, "policy checks (scope limited; not runtime/security certification)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
