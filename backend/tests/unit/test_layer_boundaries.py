"""Guard current package boundaries without adding a framework dependency."""

import ast
from importlib.util import resolve_name
from pathlib import Path
from sys import stdlib_module_names
from typing import Never

import pytest

APP = Path(__file__).resolve().parents[2] / "app"


# Reviewed source roles and explicit dependency direction; new roots require review.
_ROOT_MODULES = frozenset({"__init__.py", "config.py", "main.py", "space_composition.py"})
# Health is the only residual flat-layer entrypoint. No other paths are approved.
_HEALTH_ROLES = {
    "api/__init__.py": "health_namespace",
    "api/health.py": "health_api",
    "application/__init__.py": "health_namespace",
    "application/health.py": "health_application",
}
_HEALTH_API = "app.api.health"
_HEALTH_APPLICATION = "app.application.health"
_CONFIG = "app.config"
_COMPOSITION = "app.space_composition"
# Shared roles are classified by exact path, not an unrestricted "shared" layer.
_SHARED_ROLES = {
    "shared/__init__.py": "shared_namespace",
    "shared/kernel/__init__.py": "shared_namespace",
    "shared/kernel/identifiers.py": "shared_kernel",
    "shared/infrastructure/__init__.py": "shared_namespace",
    "shared/infrastructure/postgres/__init__.py": "shared_namespace",
    "shared/infrastructure/postgres/config.py": "shared_postgres_config",
    "shared/infrastructure/postgres/read_transaction.py": "shared_postgres_read",
    "shared/http/__init__.py": "shared_namespace",
    "shared/http/protected.py": "shared_http",
    "shared/http/protected_space_cache.py": "shared_http_cache",
}
_KERNEL = "app.shared.kernel.identifiers"
_POSTGRES_CONFIG = "app.shared.infrastructure.postgres.config"
_POSTGRES_READ = "app.shared.infrastructure.postgres.read_transaction"
_PROTECTED_HTTP = "app.shared.http.protected"
_PROTECTED_CACHE = "app.shared.http.protected_space_cache"
_SPACE_BUDGET = "app.contexts.spaces.domain.budget"
_SPACE_MEMBERSHIP = "app.contexts.spaces.domain.membership"
_SPACE_VALUE = "app.contexts.spaces.domain.space"
_SPACE_AUTHORIZATION = "app.contexts.spaces.domain.authorization"
_SPACE_GET = "app.contexts.spaces.application.get_space"
_SPACE_PORT = "app.contexts.spaces.application.ports.spaces"
_SPACE_ADAPTER = "app.contexts.spaces.adapters.postgres_space_read"
_SPACE_ROUTER = "app.contexts.spaces.api.spaces"
# Identity's public value and entrypoint are explicit, not package-level exports.
_IDENTITY_PRINCIPAL = "app.contexts.identity.domain.principal"
_IDENTITY_FEDERATION = "app.contexts.identity.domain.federated_identity"
_IDENTITY_AUTHENTICATE = "app.contexts.identity.application.authenticate"
_IDENTITY_PORTS = "app.contexts.identity.application.ports.authentication"
_IDENTITY_JWT = "app.contexts.identity.adapters.jwt_verifier"
_IDENTITY_BINDING = "app.contexts.identity.adapters.postgres_subject_binding"
_RUN_DOMAIN = "app.contexts.runs.domain.run"
_RUN_SERVICE = "app.contexts.runs.application.run_service"
_RUN_DURABLE = "app.contexts.runs.application.durable_runs"
_RUN_ONCE = "app.contexts.runs.application.run_once"
_RUN_GET = "app.contexts.runs.application.get_run_snapshot"
_RUN_PORT = "app.contexts.runs.application.ports.runs"
_RUN_SNAPSHOT_PORT = "app.contexts.runs.application.ports.run_snapshots"
_RUN_WRITE_ADAPTER = "app.contexts.runs.adapters.postgres_runs"
_RUN_READ_ADAPTER = "app.contexts.runs.adapters.postgres_run_read"
_RUN_ROUTER = "app.contexts.runs.api.runs"
_PROJECT_DOMAIN = "app.contexts.projects.domain.project"
_CONTEXT_ROLES = {
    "contexts/projects/__init__.py": "context_namespace",
    "contexts/projects/domain/__init__.py": "context_namespace",
    "contexts/projects/application/__init__.py": "context_namespace",
    "contexts/projects/domain/project.py": "projects_domain",
    "contexts/projects/application/project_projection.py": "projects_projection",
    "contexts/__init__.py": "context_namespace",
    "contexts/runs/__init__.py": "context_namespace",
    "contexts/runs/domain/__init__.py": "context_namespace",
    "contexts/runs/application/__init__.py": "context_namespace",
    "contexts/runs/application/ports/__init__.py": "context_namespace",
    "contexts/runs/adapters/__init__.py": "context_namespace",
    "contexts/runs/api/__init__.py": "context_namespace",
    "contexts/runs/domain/run.py": "runs_domain",
    "contexts/runs/application/run_service.py": "runs_service",
    "contexts/runs/application/durable_runs.py": "runs_durable",
    "contexts/runs/application/run_once.py": "runs_once",
    "contexts/runs/application/get_run_snapshot.py": "runs_snapshot",
    "contexts/runs/application/ports/runs.py": "runs_ports",
    "contexts/runs/application/ports/run_snapshots.py": "runs_snapshot_ports",
    "contexts/runs/adapters/postgres_runs.py": "runs_write_adapter",
    "contexts/runs/adapters/postgres_run_read.py": "runs_read_adapter",
    "contexts/runs/api/runs.py": "runs_api",
    "contexts/identity/__init__.py": "context_namespace",
    "contexts/identity/domain/__init__.py": "context_namespace",
    "contexts/identity/domain/principal.py": "identity_domain",
    "contexts/identity/domain/federated_identity.py": "identity_domain",
    "contexts/identity/application/__init__.py": "context_namespace",
    "contexts/identity/application/authenticate.py": "identity_application",
    "contexts/identity/application/ports/__init__.py": "context_namespace",
    "contexts/identity/application/ports/authentication.py": "identity_ports",
    "contexts/identity/adapters/__init__.py": "context_namespace",
    "contexts/identity/adapters/jwt_verifier.py": "identity_jwt_adapter",
    "contexts/identity/adapters/postgres_subject_binding.py": "identity_binding_adapter",
    "contexts/spaces/__init__.py": "context_namespace",
    "contexts/spaces/domain/__init__.py": "context_namespace",
    "contexts/spaces/domain/budget.py": "spaces_budget",
    "contexts/spaces/domain/membership.py": "spaces_membership",
    "contexts/spaces/domain/space.py": "spaces_value",
    "contexts/spaces/domain/authorization.py": "spaces_authorization",
    "contexts/spaces/application/__init__.py": "context_namespace",
    "contexts/spaces/application/get_space.py": "spaces_application",
    "contexts/spaces/application/ports/__init__.py": "context_namespace",
    "contexts/spaces/application/ports/spaces.py": "spaces_ports",
    "contexts/spaces/adapters/__init__.py": "context_namespace",
    "contexts/spaces/adapters/postgres_space_read.py": "spaces_adapter",
    "contexts/spaces/api/__init__.py": "context_namespace",
    "contexts/spaces/api/spaces.py": "spaces_api",
}
_CONTEXT_EDGES = {
    "projects_projection": frozenset({_PROJECT_DOMAIN}),
    "runs_service": frozenset({_RUN_DOMAIN, _RUN_PORT}),
    "runs_durable": frozenset({_RUN_DOMAIN, _RUN_PORT, _RUN_SERVICE}),
    "runs_once": frozenset({_RUN_DOMAIN, _RUN_SERVICE}),
    "runs_snapshot": frozenset({_RUN_DOMAIN, _RUN_SNAPSHOT_PORT, _IDENTITY_PRINCIPAL}),
    "runs_ports": frozenset({_RUN_DOMAIN}),
    "runs_snapshot_ports": frozenset({_RUN_DOMAIN}),
    "runs_write_adapter": frozenset({_RUN_DOMAIN, _RUN_PORT, _RUN_SERVICE}),
    "runs_read_adapter": frozenset({_RUN_DOMAIN, _RUN_SNAPSHOT_PORT}),
    "runs_api": frozenset({_RUN_DOMAIN, _RUN_GET, _IDENTITY_AUTHENTICATE}),
    "main.py": frozenset({_SPACE_ROUTER, _RUN_ROUTER}),
    "space_composition.py": frozenset(
        {
            _IDENTITY_AUTHENTICATE,
            _IDENTITY_JWT,
            _IDENTITY_BINDING,
            _SPACE_GET,
            _SPACE_ADAPTER,
            _RUN_GET,
            _RUN_READ_ADAPTER,
        }
    ),
    "identity_domain": frozenset({_IDENTITY_PRINCIPAL, _IDENTITY_FEDERATION}),
    "identity_application": frozenset({_IDENTITY_PRINCIPAL, _IDENTITY_FEDERATION, _IDENTITY_PORTS}),
    "identity_ports": frozenset({_IDENTITY_FEDERATION}),
    "identity_jwt_adapter": frozenset({_IDENTITY_FEDERATION, _IDENTITY_PORTS}),
    "identity_binding_adapter": frozenset({_IDENTITY_FEDERATION, _IDENTITY_PORTS}),
    "spaces_value": frozenset({_SPACE_BUDGET}),
    "spaces_authorization": frozenset({_IDENTITY_PRINCIPAL, _SPACE_MEMBERSHIP}),
    "spaces_application": frozenset(
        {
            _IDENTITY_PRINCIPAL,
            _SPACE_AUTHORIZATION,
            _SPACE_MEMBERSHIP,
            _SPACE_VALUE,
            _SPACE_PORT,
        }
    ),
    "spaces_ports": frozenset({_SPACE_MEMBERSHIP, _SPACE_VALUE}),
    "spaces_adapter": frozenset({_SPACE_BUDGET, _SPACE_MEMBERSHIP, _SPACE_VALUE, _SPACE_PORT}),
    "spaces_api": frozenset({_IDENTITY_AUTHENTICATE, _SPACE_GET}),
}

# External consumers import named public symbols, not module objects or its internal imports.
_PUBLIC_SYMBOLS = {
    "runs_snapshot": {_IDENTITY_PRINCIPAL: frozenset({"Principal"})},
    "runs_api": {
        _IDENTITY_AUTHENTICATE: frozenset({"AuthenticationDenied", "AuthenticationUnavailable"}),
    },
    "health_api": {_HEALTH_APPLICATION: frozenset({"liveness"})},
    "space_composition.py": {
        _IDENTITY_AUTHENTICATE: frozenset({"Authenticate"}),
        _IDENTITY_JWT: frozenset({"RS256AccessTokenVerifier"}),
        _IDENTITY_BINDING: frozenset({"PostgresSubjectBindingRepository"}),
        _SPACE_GET: frozenset({"GetSpace"}),
        _SPACE_ADAPTER: frozenset({"PostgresSpaceReadRepository"}),
        _RUN_GET: frozenset({"GetRunSnapshot"}),
        _RUN_READ_ADAPTER: frozenset({"PostgresRunReadRepository"}),
    },
    "main.py": {
        _HEALTH_API: frozenset({"router"}),
        _CONFIG: frozenset({"Settings"}),
        _COMPOSITION: frozenset({"load_space_services", "load_run_snapshot_service"}),
        _SPACE_ROUTER: frozenset({"router"}),
        _RUN_ROUTER: frozenset({"router"}),
        _PROTECTED_CACHE: frozenset({"NoSpaceCache"}),
    },
    "spaces_authorization": {_IDENTITY_PRINCIPAL: frozenset({"Principal"})},
    "spaces_application": {_IDENTITY_PRINCIPAL: frozenset({"Principal"})},
    "spaces_api": {
        _IDENTITY_AUTHENTICATE: frozenset({"AuthenticationDenied", "AuthenticationUnavailable"}),
        _SPACE_GET: frozenset({"SpaceLookupFailed", "SpaceUnavailable"}),
    },
}

_SHARED_EDGES = {
    "projects_domain": frozenset({_KERNEL}),
    "runs_domain": frozenset({_KERNEL}),
    "runs_snapshot": frozenset({_KERNEL}),
    "runs_write_adapter": frozenset({_KERNEL, _POSTGRES_CONFIG}),
    "runs_read_adapter": frozenset({_KERNEL, _POSTGRES_READ}),
    "runs_api": frozenset({_KERNEL, _PROTECTED_HTTP}),
    "space_composition.py": frozenset({_POSTGRES_CONFIG}),
    "shared_postgres_read": frozenset({_POSTGRES_CONFIG}),
    "shared_http_cache": frozenset({_PROTECTED_HTTP}),
    "main.py": frozenset({_PROTECTED_CACHE}),
    "spaces_membership": frozenset({_KERNEL}),
    "spaces_value": frozenset({_KERNEL}),
    "spaces_authorization": frozenset({_KERNEL}),
    "spaces_application": frozenset({_KERNEL}),
    "spaces_ports": frozenset({_KERNEL}),
    "spaces_adapter": frozenset({_KERNEL, _POSTGRES_READ}),
    "spaces_api": frozenset({_KERNEL, _PROTECTED_HTTP}),
    "identity_domain": frozenset({_KERNEL}),
    "identity_ports": frozenset({_KERNEL}),
    "identity_binding_adapter": frozenset({_KERNEL, _POSTGRES_READ}),
}

# Exact residual/root modules, never prefixes or package objects.
_LOCAL_EDGES = {
    "health_api": frozenset({_HEALTH_APPLICATION}),
    "main.py": frozenset({_HEALTH_API, _CONFIG, _COMPOSITION}),
}
_HTTP_LIBRARIES = frozenset({"anyio", "fastapi", "pydantic", "starlette"})
_EXTERNAL = {
    "runs_api": _HTTP_LIBRARIES,
    "runs_write_adapter": frozenset({"psycopg"}),
    "health_api": frozenset({"fastapi", "pydantic"}),
    "shared_http": _HTTP_LIBRARIES,
    "shared_http_cache": _HTTP_LIBRARIES,
    "spaces_api": _HTTP_LIBRARIES,
    "shared_postgres_read": frozenset({"psycopg"}),
    "identity_jwt_adapter": frozenset({"cryptography", "jwt"}),
    "main.py": frozenset({"fastapi"}),
    "space_composition.py": frozenset({"cryptography", "psycopg"}),
    # No third-party workflow runtime yet; a reviewed dependency needs an explicit edge.
}


def _reject(source: Path, reason: str, line: int = 0) -> Never:
    """Fixed category, bounded repo-relative source, no inspected source/trace echo."""
    raise AssertionError(f"{source.as_posix()[:160]}:{line}: {reason[:160]}") from None


def _source_role(source: Path) -> str:
    parts = source.parts
    if source.as_posix() in _HEALTH_ROLES:
        return _HEALTH_ROLES[source.as_posix()]
    if source.as_posix() in _SHARED_ROLES:
        return _SHARED_ROLES[source.as_posix()]
    if source.as_posix() in _CONTEXT_ROLES:
        return _CONTEXT_ROLES[source.as_posix()]
    if len(parts) == 1 and parts[0] in _ROOT_MODULES:
        return parts[0]
    _reject(source, "Unclassified Python source")


def _allowed(role: str, module: str) -> bool:
    parts = module.split(".")
    if parts[0] != "app":
        # No dynamic module loaders as a shortcut around the static architecture map.
        return parts[0] != "importlib" and (
            parts[0] in stdlib_module_names or parts[0] in _EXTERNAL.get(role, ())
        )
    if len(parts) < 2:
        return False  # bare app can hide attributes/imports without a boundary
    if parts[1] == "shared":
        return module in _SHARED_EDGES.get(role, ())
    if parts[1] == "contexts":
        return module in _CONTEXT_EDGES.get(role, ())
    return module in _LOCAL_EDGES.get(role, ())


def _import_targets(tree: ast.AST, source: Path, role: str) -> list[tuple[int, str]]:
    # Both a normal module and package __init__ resolve relative to containing package.
    package = ".".join(("app", *source.parent.parts))
    result: list[tuple[int, str]] = []
    for node in ast.walk(tree):  # includes function-local and TYPE_CHECKING imports
        if (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Name)
            and node.func.id == "__import__"
        ):
            _reject(source, "Dynamic import shortcut", node.lineno)
        if isinstance(node, ast.Import):
            if any(alias.name in _PUBLIC_SYMBOLS.get(role, {}) for alias in node.names):
                _reject(source, "Import explicit context public symbol", node.lineno)
            result.extend((node.lineno, alias.name) for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            if any(alias.name == "*" for alias in node.names):
                _reject(source, "Ambiguous wildcard import", node.lineno)
            module = node.module or ""
            if node.level:
                try:
                    module = resolve_name("." * node.level + module, package)
                except ImportError:
                    _reject(source, "Invalid relative import", node.lineno)
            public_symbols = _PUBLIC_SYMBOLS.get(role, {}).get(module)
            if public_symbols is not None and any(
                alias.name not in public_symbols for alias in node.names
            ):
                _reject(source, "Forbidden context symbol import", node.lineno)
            if module == "app":
                # 'from app import config as x' imports a module, not its public symbol.
                targets = [f"app.{alias.name}" for alias in node.names]
                if any(target in _PUBLIC_SYMBOLS.get(role, {}) for target in targets):
                    _reject(source, "Import explicit context public symbol", node.lineno)
                result.extend((node.lineno, target) for target in targets)
            else:
                # E.g. 'from app.domain.run import Run' targets the module, not Run.
                result.append((node.lineno, module))
    return result


def assert_layer(path: Path, root: Path) -> None:
    source = path.relative_to(root)
    role = _source_role(source)
    if path.is_symlink() or not path.is_file():
        _reject(source, "Unsafe or missing Python source")
    try:
        tree = ast.parse(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, SyntaxError):
        _reject(source, "Unreadable or invalid Python source")
    for line, module in _import_targets(tree, source, role):
        if not _allowed(role, module):
            _reject(source, f"Forbidden static dependency: {module[:100]}", line)


def assert_tree(root: Path) -> None:
    if root.is_symlink() or not root.is_dir():
        _reject(Path("app"), "Missing or unsafe application root")
    required = [root / name for name in _ROOT_MODULES]
    required.extend(root / health for health in _HEALTH_ROLES)
    required.extend(root / shared for shared in _SHARED_ROLES)
    required.extend(root / context for context in _CONTEXT_ROLES)
    for path in sorted(required):
        if path.is_symlink() or path.parent.is_symlink() or not path.is_file():
            _reject(path.relative_to(root), "Missing or unsafe required Python source")
    for path in sorted(root.rglob("*")):
        if path.is_symlink():
            _reject(path.relative_to(root), "Symlink inside application tree")
        if path.suffix == ".py":
            assert_layer(path, root)


def test_application_and_domain_do_not_depend_on_outer_layers() -> None:
    assert_tree(APP)


# QA pre-code Given/When/Then cases. The old predicate is exercised as-is before
# replacing it; a missing helper/import/build error isn't a meaningful RED.
@pytest.mark.parametrize(
    ("source_path", "statement"),
    [
        (
            "contexts/spaces/domain/space.py",
            "from app.space_composition import load_space_services",
        ),
        ("contexts/runs/application/run_service.py", "import app.space_composition as service"),
        ("contexts/spaces/domain/space.py", "from app import space_composition as service"),
        (
            "contexts/runs/application/run_service.py",
            "from .... import space_composition as service",
        ),
        (
            "contexts/spaces/api/spaces.py",
            "from app.adapters.postgres_read import PostgresReadRepository",
        ),
        ("api/__init__.py", "from .. import adapters as db"),
        ("contexts/runs/adapters/postgres_runs.py", "from app import workflows"),
        ("contexts/runs/application/durable_runs.py", "from app.adapters import postgres_runs"),
        ("contexts/spaces/domain/space.py", "import app.unknown"),
        ("contexts/runs/application/run_service.py", "from app import unknown as helper"),
        ("contexts/spaces/domain/space.py", "from app.domainish import Value"),
        ("contexts/spaces/api/spaces.py", "import app.unknown"),
        ("contexts/spaces/domain/space.py", "import app"),
        ("contexts/runs/application/run_service.py", "from app import *"),
        ("contexts/spaces/domain/space.py", "from app.domain import *"),
        ("contexts/spaces/domain/space.py", "from app.application import authenticate"),
        ("contexts/spaces/domain/space.py", "from ..application import authenticate"),
        ("contexts/runs/application/run_service.py", "from app import adapters as db"),
        (
            "contexts/runs/application/run_service.py",
            "from typing import TYPE_CHECKING\nif TYPE_CHECKING:\n    from app import adapters",
        ),
        ("contexts/runs/adapters/postgres_runs.py", "from app.api import spaces"),
        ("contexts/spaces/domain/space.py", "import psycopg"),
        ("contexts/runs/application/run_service.py", "from pydantic import BaseModel"),
        ("config.py", "from app.adapters import postgres_read"),
        ("__init__.py", "from app import main"),
        ("unclassified/example.py", "import os"),
        ("unknown.py", "import os"),
        ("contexts/spaces/api/spaces.py", "from app import config"),
        ("contexts/spaces/api/spaces.py", "import psycopg"),
        ("contexts/runs/adapters/postgres_runs.py", "from fastapi import Request"),
        ("contexts/runs/application/durable_runs.py", "import jwt"),
        ("config.py", "import fastapi"),
        ("contexts/runs/application/run_service.py", "from ..... import app"),
    ],
)
def test_invalid_layer_dependencies(tmp_path: Path, source_path: str, statement: str) -> None:
    source = tmp_path / source_path
    source.parent.mkdir(parents=True, exist_ok=True)
    source.write_text(statement, encoding="utf-8")
    with pytest.raises(AssertionError):
        assert_layer(source, tmp_path)


@pytest.mark.parametrize(
    ("source_path", "statement"),
    [
        (
            "contexts/spaces/domain/membership.py",
            "from app.shared.kernel.identifiers import PrincipalId as Actor",
        ),
        (
            "contexts/spaces/domain/membership.py",
            "from ....shared.kernel.identifiers import PrincipalId",
        ),
        ("contexts/spaces/domain/__init__.py", '"""Domain namespace."""'),
        (
            "contexts/runs/application/ports/runs.py",
            "from ...domain.run import Run",
        ),
        (
            "contexts/runs/application/run_service.py",
            "from ..domain.run import Run",
        ),
        (
            "contexts/runs/application/run_service.py",
            "from app.contexts.runs.application.ports.runs import RunPermission",
        ),
        ("contexts/runs/application/run_service.py", "from collections.abc import Generator"),
        (
            "contexts/spaces/api/spaces.py",
            "from fastapi import Request\nfrom pydantic import BaseModel",
        ),
        ("contexts/spaces/api/spaces.py", "import anyio\nfrom starlette.types import ASGIApp"),
        (
            "contexts/runs/api/runs.py",
            "from app.contexts.runs.application.get_run_snapshot import RunSnapshotUnavailable",
        ),
        (
            "contexts/identity/adapters/jwt_verifier.py",
            "from cryptography.hazmat.primitives.asymmetric.rsa import RSAPublicKey",
        ),
        (
            "contexts/runs/adapters/postgres_runs.py",
            "import psycopg\nfrom psycopg.rows import tuple_row",
        ),
        ("contexts/identity/adapters/jwt_verifier.py", "import jwt"),
        (
            "contexts/runs/application/durable_runs.py",
            "from app.contexts.runs.application.run_service import RunService",
        ),
        (
            "main.py",
            "from app.api.health import router as health_router\n"
            "from app.config import Settings\n"
            "from app.space_composition import load_run_snapshot_service, load_space_services",
        ),
        (
            "space_composition.py",
            "from app.contexts.spaces.adapters.postgres_space_read "
            "import PostgresSpaceReadRepository\n"
            "from app.contexts.spaces.application.get_space import GetSpace",
        ),
        ("config.py", "from dataclasses import dataclass\nfrom urllib.parse import urlsplit"),
        ("__init__.py", '"""Root namespace."""'),
        ("api/__init__.py", '"""Health API namespace."""'),
        ("application/__init__.py", '"""Health application namespace."""'),
        (
            "api/health.py",
            "from fastapi import APIRouter\nfrom app.application.health import liveness",
        ),
        ("api/health.py", "from ..application.health import liveness as process_liveness"),
        ("application/health.py", "from typing import Literal"),
    ],
)
def test_valid_layer_dependencies(tmp_path: Path, source_path: str, statement: str) -> None:
    source = tmp_path / source_path
    source.parent.mkdir(parents=True, exist_ok=True)
    source.write_text(statement, encoding="utf-8")
    assert_layer(source, tmp_path)


def test_incomplete_tree_is_rejected(tmp_path: Path) -> None:
    with pytest.raises(AssertionError):
        assert_tree(tmp_path)


def _write_classified_tree(root: Path) -> None:
    for name in (*_ROOT_MODULES, *_HEALTH_ROLES, *_SHARED_ROLES, *_CONTEXT_ROLES):
        source = root / name
        source.parent.mkdir(parents=True, exist_ok=True)
        source.write_text("", encoding="utf-8")


def test_boundary_tree_checks_every_classified_module(tmp_path: Path) -> None:
    _write_classified_tree(tmp_path)
    assert_tree(tmp_path)
    source = tmp_path / "api" / "health.py"
    source.write_text("from app.contexts.runs.adapters.postgres_runs import X", encoding="utf-8")
    with pytest.raises(AssertionError, match="Forbidden static dependency"):
        assert_tree(tmp_path)
    source.write_text("from app.application.health import liveness", encoding="utf-8")
    assert_tree(tmp_path)
    nested = tmp_path / "api" / "nested" / "__init__.py"
    nested.parent.mkdir()
    nested.write_text("", encoding="utf-8")
    with pytest.raises(AssertionError, match="Unclassified Python source"):
        assert_tree(tmp_path)
    nested.unlink()
    (tmp_path / "unknown.py").write_text("import os", encoding="utf-8")
    with pytest.raises(AssertionError, match="Unclassified Python source"):
        assert_tree(tmp_path)


@pytest.mark.parametrize(
    "source_path",
    ["api/__init__.py", "api/health.py", "application/__init__.py", "application/health.py"],
)
def test_residual_health_paths_are_required(tmp_path: Path, source_path: str) -> None:
    _write_classified_tree(tmp_path)
    (tmp_path / source_path).unlink()
    with pytest.raises(AssertionError, match="Missing or unsafe required Python source"):
        assert_tree(tmp_path)


def test_classified_source_symlink_is_rejected(tmp_path: Path) -> None:
    _write_classified_tree(tmp_path)
    source = tmp_path / "api" / "health.py"
    source.unlink()
    source.symlink_to(tmp_path / "application" / "health.py")
    with pytest.raises(AssertionError, match="Missing or unsafe required Python source"):
        assert_tree(tmp_path)


@pytest.mark.parametrize(
    ("source_path", "statement"),
    [
        ("shared/__init__.py", '"""Shared namespace."""'),
        ("shared/kernel/identifiers.py", "from uuid import UUID"),
        ("shared/infrastructure/postgres/config.py", "import re"),
        (
            "shared/infrastructure/postgres/read_transaction.py",
            "import psycopg\nfrom .config import has_ambient_pg",
        ),
        ("shared/http/protected.py", "from fastapi import Request"),
        (
            "contexts/spaces/domain/space.py",
            "from app.shared.kernel.identifiers import PrincipalId",
        ),
        (
            "contexts/spaces/application/get_space.py",
            "from ....shared.kernel.identifiers import SpaceId",
        ),
        (
            "contexts/runs/adapters/postgres_run_read.py",
            "from app.shared.infrastructure.postgres.read_transaction import fetch_read_only",
        ),
        ("contexts/spaces/api/spaces.py", "from app.shared.http.protected import bearer_token"),
        (
            "space_composition.py",
            "from app.shared.infrastructure.postgres.config import tls_profile",
        ),
    ],
)
def test_valid_shared_foundation_edges(tmp_path: Path, source_path: str, statement: str) -> None:
    source = tmp_path / source_path
    source.parent.mkdir(parents=True, exist_ok=True)
    source.write_text(statement, encoding="utf-8")
    assert_layer(source, tmp_path)


@pytest.mark.parametrize(
    ("source_path", "statement"),
    [
        ("shared/kernel/identifiers.py", "from app.domain.run import Run"),
        ("shared/kernel/identifiers.py", "import psycopg"),
        (
            "shared/kernel/identifiers.py",
            "from app.shared.infrastructure.postgres.config import tls_profile",
        ),
        ("shared/infrastructure/postgres/config.py", "import psycopg"),
        (
            "shared/infrastructure/postgres/read_transaction.py",
            "from app.application.get_space import GetSpace",
        ),
        (
            "shared/infrastructure/postgres/read_transaction.py",
            "from app.shared.http.protected import bearer_token",
        ),
        (
            "shared/http/protected.py",
            "from app.shared.infrastructure.postgres.config import tls_profile",
        ),
        ("shared/http/protected.py", "import psycopg"),
        ("shared/http/protected.py", "from app.api.spaces import router"),
        ("shared/__init__.py", "from app.shared.kernel.identifiers import PrincipalId"),
        ("shared/kernel/__init__.py", "from .identifiers import PrincipalId"),
        ("shared/kernel/unknown.py", "import os"),
        ("shared/infrastructure/other.py", "import os"),
        ("contexts/spaces/domain/space.py", "from app.shared import infrastructure"),
        ("contexts/spaces/domain/space.py", "from app.shared.kernel.identifiers import *"),
        ("contexts/runs/application/run_service.py", "from ....shared import http as h"),
        (
            "contexts/runs/application/run_service.py",
            "from app.shared.http.protected import bearer_token",
        ),
        (
            "contexts/runs/adapters/postgres_runs.py",
            "from app.shared.http.protected import bearer_token",
        ),
        (
            "contexts/spaces/api/spaces.py",
            "from app.shared.infrastructure.postgres.config import tls_profile",
        ),
        ("contexts/spaces/api/spaces.py", "from app.shared.kernel import identifiers"),
        ("main.py", "import app.shared"),
        ("space_composition.py", "from app.shared.http.protected import bearer_token"),
        (
            "contexts/spaces/domain/space.py",
            "from typing import TYPE_CHECKING\nif TYPE_CHECKING:\n"
            "    import app.shared.http.protected",
        ),
    ],
)
def test_invalid_shared_foundation_edges(tmp_path: Path, source_path: str, statement: str) -> None:
    source = tmp_path / source_path
    source.parent.mkdir(parents=True, exist_ok=True)
    source.write_text(statement, encoding="utf-8")
    with pytest.raises(AssertionError):
        assert_layer(source, tmp_path)


@pytest.mark.parametrize(
    "statement",
    [
        "import importlib",
        "from importlib import import_module",
        "__import__('app.shared.http.protected')",
    ],
)
def test_dynamic_import_shortcuts_are_rejected(tmp_path: Path, statement: str) -> None:
    source = tmp_path / "contexts" / "spaces" / "domain" / "space.py"
    source.parent.mkdir(parents=True)
    source.write_text(statement, encoding="utf-8")
    with pytest.raises(AssertionError):
        assert_layer(source, tmp_path)


@pytest.mark.parametrize(
    ("source_path", "statement"),
    [
        ("contexts/__init__.py", '"""Contexts."""'),
        (
            "contexts/identity/domain/principal.py",
            "from app.shared.kernel.identifiers import PrincipalId",
        ),
        (
            "contexts/identity/application/authenticate.py",
            "from ..domain.principal import Principal",
        ),
        (
            "contexts/identity/application/ports/authentication.py",
            "from app.contexts.identity.domain.federated_identity import FederatedSubject",
        ),
        (
            "contexts/identity/adapters/jwt_verifier.py",
            "import jwt\nfrom ..application.ports.authentication import InvalidCredential",
        ),
        (
            "contexts/identity/adapters/postgres_subject_binding.py",
            "from app.shared.infrastructure.postgres.read_transaction import fetch_read_only",
        ),
        (
            "contexts/spaces/domain/authorization.py",
            "from app.contexts.identity.domain.principal import Principal",
        ),
        (
            "contexts/runs/application/get_run_snapshot.py",
            "from ....contexts.identity.domain.principal import Principal",
        ),
        (
            "contexts/runs/api/runs.py",
            "from app.contexts.identity.application.authenticate import AuthenticationDenied",
        ),
        (
            "space_composition.py",
            "from app.contexts.identity.adapters.postgres_subject_binding "
            "import PostgresSubjectBindingRepository",
        ),
    ],
)
def test_valid_identity_context_edges(tmp_path: Path, source_path: str, statement: str) -> None:
    source = tmp_path / source_path
    source.parent.mkdir(parents=True, exist_ok=True)
    source.write_text(statement, encoding="utf-8")
    assert_layer(source, tmp_path)


@pytest.mark.parametrize(
    ("source_path", "statement"),
    [
        ("contexts/__init__.py", "from app.contexts.identity.domain.principal import Principal"),
        ("contexts/identity/__init__.py", "from .application.authenticate import Authenticate"),
        (
            "contexts/identity/domain/principal.py",
            "from app.domain.membership import SpaceMembership",
        ),
        (
            "contexts/identity/domain/principal.py",
            "from ..application.authenticate import Authenticate",
        ),
        ("contexts/identity/domain/federated_identity.py", "import jwt"),
        (
            "contexts/identity/application/authenticate.py",
            "from ..adapters.jwt_verifier import RS256AccessTokenVerifier",
        ),
        (
            "contexts/identity/application/authenticate.py",
            "from app.application.get_space import GetSpace",
        ),
        ("contexts/identity/adapters/jwt_verifier.py", "from app.api.spaces import router"),
        (
            "contexts/identity/adapters/jwt_verifier.py",
            "from .postgres_subject_binding import PostgresSubjectBindingRepository",
        ),
        (
            "contexts/identity/adapters/postgres_subject_binding.py",
            "from app.shared.http.protected import bearer_token",
        ),
        ("contexts/identity/adapters/postgres_subject_binding.py", "import jwt"),
        ("contexts/identity/extra.py", "import os"),
        (
            "contexts/spaces/application/get_space.py",
            "from app.contexts.identity.application.ports.authentication import SubjectBinding",
        ),
        (
            "contexts/runs/api/runs.py",
            "from app.contexts.identity.domain.federated_identity import FederatedSubject",
        ),
        (
            "contexts/runs/adapters/postgres_runs.py",
            "from app.contexts.identity.adapters.jwt_verifier import RS256AccessTokenVerifier",
        ),
        (
            "contexts/spaces/domain/authorization.py",
            "from app.contexts.identity.application.authenticate import Authenticate",
        ),
        ("contexts/spaces/api/spaces.py", "from app.contexts import identity"),
        (
            "contexts/spaces/domain/authorization.py",
            "from ....contexts.identity.domain import principal",
        ),
        (
            "contexts/spaces/application/get_space.py",
            "from typing import TYPE_CHECKING\nif TYPE_CHECKING:\n"
            "    from app.contexts.identity.adapters import jwt_verifier",
        ),
        (
            "space_composition.py",
            "from app.contexts.identity.application.ports.authentication import SubjectBinding",
        ),
    ],
)
def test_invalid_identity_context_edges(tmp_path: Path, source_path: str, statement: str) -> None:
    source = tmp_path / source_path
    source.parent.mkdir(parents=True, exist_ok=True)
    source.write_text(statement, encoding="utf-8")
    with pytest.raises(AssertionError):
        assert_layer(source, tmp_path)


@pytest.mark.parametrize(
    ("source_path", "statement"),
    [
        (
            "contexts/spaces/api/spaces.py",
            "from app.contexts.identity.application.authenticate import SubjectBinding",
        ),
        (
            "contexts/spaces/api/spaces.py",
            "import app.contexts.identity.application.authenticate as auth",
        ),
        (
            "contexts/spaces/application/get_space.py",
            "from app.contexts.identity.domain.principal import PrincipalId",
        ),
        (
            "contexts/spaces/domain/authorization.py",
            "import app.contexts.identity.domain.principal as model",
        ),
        (
            "space_composition.py",
            "from app.contexts.identity.adapters.postgres_subject_binding import FederatedSubject",
        ),
    ],
)
def test_context_import_cannot_bypass_public_symbols(
    tmp_path: Path, source_path: str, statement: str
) -> None:
    source = tmp_path / source_path
    source.parent.mkdir(parents=True, exist_ok=True)
    source.write_text(statement, encoding="utf-8")
    with pytest.raises(AssertionError):
        assert_layer(source, tmp_path)


@pytest.mark.parametrize(
    ("source_path", "statement"),
    [
        ("contexts/spaces/domain/budget.py", "from enum import StrEnum"),
        ("contexts/spaces/domain/space.py", "from .budget import BudgetPreference"),
        (
            "contexts/spaces/domain/membership.py",
            "from app.shared.kernel.identifiers import PrincipalId",
        ),
        (
            "contexts/spaces/domain/authorization.py",
            "from app.contexts.identity.domain.principal import Principal",
        ),
        (
            "contexts/spaces/application/get_space.py",
            "from .ports.spaces import SpaceReadRepository",
        ),
        (
            "contexts/spaces/application/ports/spaces.py",
            "from ...domain.membership import SpaceMembership",
        ),
        (
            "contexts/spaces/adapters/postgres_space_read.py",
            "from app.shared.infrastructure.postgres.read_transaction import fetch_read_only",
        ),
        (
            "contexts/spaces/api/spaces.py",
            "from app.contexts.identity.application.authenticate import AuthenticationDenied",
        ),
        ("shared/http/protected_space_cache.py", "from .protected import problem"),
        ("main.py", "from app.contexts.spaces.api.spaces import router"),
        ("main.py", "from app.shared.http.protected_space_cache import NoSpaceCache"),
        ("space_composition.py", "from app.contexts.spaces.application.get_space import GetSpace"),
        (
            "space_composition.py",
            "from app.contexts.spaces.adapters.postgres_space_read "
            "import PostgresSpaceReadRepository",
        ),
    ],
)
def test_valid_spaces_context_edges(tmp_path: Path, source_path: str, statement: str) -> None:
    source = tmp_path / source_path
    source.parent.mkdir(parents=True, exist_ok=True)
    source.write_text(statement, encoding="utf-8")
    assert_layer(source, tmp_path)


@pytest.mark.parametrize(
    ("source_path", "statement"),
    [
        ("contexts/spaces/__init__.py", "from .domain.space import Space"),
        ("contexts/spaces/domain/budget.py", "import psycopg"),
        (
            "contexts/spaces/domain/membership.py",
            "from app.contexts.identity.domain.federated_identity import FederatedSubject",
        ),
        (
            "contexts/spaces/domain/authorization.py",
            "from app.contexts.identity.application.authenticate import Authenticate",
        ),
        (
            "contexts/spaces/application/get_space.py",
            "from ..adapters.postgres_space_read import PostgresSpaceReadRepository",
        ),
        (
            "contexts/spaces/application/ports/spaces.py",
            "from app.application.ports.runs import RunUnitOfWork",
        ),
        (
            "contexts/spaces/adapters/postgres_space_read.py",
            "from app.contexts.identity.adapters.postgres_subject_binding "
            "import PostgresSubjectBindingRepository",
        ),
        (
            "contexts/spaces/api/spaces.py",
            "from app.contexts.identity.application.authenticate import SubjectBinding",
        ),
        (
            "contexts/spaces/api/spaces.py",
            "from app.contexts.identity.adapters.jwt_verifier import RS256AccessTokenVerifier",
        ),
        ("contexts/spaces/api/spaces.py", "from app.api.runs import router"),
        (
            "contexts/spaces/api/spaces.py",
            "import app.contexts.identity.application.authenticate as auth",
        ),
        (
            "shared/http/protected_space_cache.py",
            "from app.contexts.spaces.api.spaces import router",
        ),
        (
            "shared/http/protected_space_cache.py",
            "from app.shared.infrastructure.postgres.config import tls_profile",
        ),
        (
            "contexts/runs/domain/run.py",
            "from app.contexts.spaces.domain.membership import SpaceMembership",
        ),
        (
            "contexts/runs/application/run_service.py",
            "from app.contexts.spaces.application.ports.spaces import SpaceReadRepository",
        ),
        (
            "contexts/runs/adapters/postgres_runs.py",
            "from app.contexts.spaces.adapters.postgres_space_read "
            "import PostgresSpaceReadRepository",
        ),
        ("contexts/runs/api/runs.py", "from ....contexts.spaces.api.spaces import router"),
        ("space_composition.py", "from app.contexts.spaces.domain.space import Space"),
        (
            "contexts/identity/domain/principal.py",
            "from app.contexts.spaces.domain.membership import SpaceMembership",
        ),
        ("main.py", "from app.contexts.spaces import api"),
        ("main.py", "from app.shared.http.protected_space_cache import logging"),
        ("main.py", "import app.shared.http.protected_space_cache as cache"),
    ],
)
def test_invalid_spaces_context_edges(tmp_path: Path, source_path: str, statement: str) -> None:
    source = tmp_path / source_path
    source.parent.mkdir(parents=True, exist_ok=True)
    source.write_text(statement, encoding="utf-8")
    with pytest.raises(AssertionError):
        assert_layer(source, tmp_path)


# AO024: exercise exact reviewed Runs context edges against the old guard first.
@pytest.mark.parametrize(
    ("source_path", "statement", "allowed"),
    [
        ("contexts/runs/domain/run.py", "from app.shared.kernel.identifiers import SpaceId", True),
        ("contexts/runs/application/run_service.py", "from ..domain.run import Run", True),
        ("contexts/runs/application/run_service.py", "from .ports.runs import RunPermission", True),
        (
            "contexts/runs/application/durable_runs.py",
            "from .run_service import _checked_scope",
            True,
        ),
        ("contexts/runs/application/run_once.py", "from .run_service import RunUnavailable", True),
        (
            "contexts/runs/application/get_run_snapshot.py",
            "from app.contexts.identity.domain.principal import Principal",
            True,
        ),
        ("contexts/runs/application/ports/runs.py", "from ...domain.run import RunScope", True),
        ("contexts/runs/application/ports/run_snapshots.py", "from ...domain.run import Run", True),
        ("contexts/runs/adapters/postgres_runs.py", "import psycopg", True),
        ("contexts/runs/adapters/postgres_run_read.py", "from ..domain.run import RunScope", True),
        (
            "contexts/runs/api/runs.py",
            "from app.contexts.identity.application.authenticate import AuthenticationDenied",
            True,
        ),
        ("main.py", "from app.contexts.runs.api.runs import router", True),
        (
            "space_composition.py",
            "from app.contexts.runs.application.get_run_snapshot import GetRunSnapshot",
            True,
        ),
        (
            "space_composition.py",
            "from app.contexts.runs.adapters.postgres_run_read import PostgresRunReadRepository",
            True,
        ),
        ("contexts/runs/domain/run.py", "import psycopg", False),
        ("contexts/runs/domain/run.py", "from ..application.run_service import RunService", False),
        ("contexts/runs/application/run_once.py", "from ..adapters.postgres_runs import X", False),
        ("contexts/runs/api/runs.py", "from ..adapters.postgres_runs import X", False),
        (
            "contexts/runs/application/get_run_snapshot.py",
            "from app.contexts.identity.domain.principal import PrincipalId",
            False,
        ),
        ("contexts/runs/api/runs.py", "from app.contexts.spaces.domain.space import Space", False),
        ("contexts/runs/__init__.py", "from .domain.run import Run", False),
        ("contexts/runs/extra.py", "import os", False),
        (
            "contexts/spaces/application/get_space.py",
            "from app.contexts.runs.domain.run import Run",
            False,
        ),
        ("main.py", "from app.contexts.runs.api.runs import RunSnapshotView", False),
        ("main.py", "import app.contexts.runs.api.runs as runs", False),
        (
            "space_composition.py",
            "from app.contexts.runs.application.run_once import run_once",
            False,
        ),
        (
            "space_composition.py",
            "from app.contexts.runs.adapters.postgres_runs import PostgresRunUnitOfWork",
            False,
        ),
        (
            "space_composition.py",
            "from app.contexts.runs.application.get_run_snapshot import Principal",
            False,
        ),
        (
            "contexts/runs/application/get_run_snapshot.py",
            "from app.contexts.identity.domain import principal",
            False,
        ),
    ],
)
def test_runs_context_edges(
    tmp_path: Path, source_path: str, statement: str, allowed: bool
) -> None:
    source = tmp_path / source_path
    source.parent.mkdir(parents=True, exist_ok=True)
    source.write_text(statement, encoding="utf-8")
    if allowed:
        assert_layer(source, tmp_path)
    else:
        with pytest.raises(AssertionError):
            assert_layer(source, tmp_path)


# AO-029 R0: these scenarios fail on the old prefix allowlist, before cleanup.
@pytest.mark.parametrize(
    "source_path",
    [
        "domain/future.py",
        "application/new.py",
        "api/nested/new.py",
        "adapters/new.py",
        "workflows/new.py",
        "application/ports/__init__.py",
        "adapters/__init__.py",
        "domain/__init__.py",
        "workflows/__init__.py",
    ],
)
def test_retired_flat_source_even_without_imports_is_rejected(
    tmp_path: Path, source_path: str
) -> None:
    source = tmp_path / source_path
    source.parent.mkdir(parents=True, exist_ok=True)
    source.write_text('"""Unreviewed source."""', encoding="utf-8")
    with pytest.raises(AssertionError, match="Unclassified Python source"):
        assert_layer(source, tmp_path)


@pytest.mark.parametrize(
    ("source_path", "statement"),
    [
        ("main.py", "import app.api.unknown"),
        ("main.py", "from app.api import unknown"),
        ("main.py", "import app.application.foo"),
        ("main.py", "from app import api"),
        ("main.py", "from app.api import health"),
        ("main.py", "import app.api.health as health"),
        ("main.py", "from app.api.health import HealthResponse"),
        ("main.py", "from app import config"),
        ("main.py", "from . import space_composition"),
        ("main.py", "from app.space_composition import _compose"),
        ("space_composition.py", "from app.api.health import router"),
        ("space_composition.py", "from app.domain.future import Domain"),
        ("space_composition.py", "from app.application.health import liveness"),
        ("space_composition.py", "from app.config import Settings"),
        ("main.py", "import psycopg"),
        ("main.py", "import jwt"),
        ("space_composition.py", "import fastapi"),
        ("api/health.py", "import starlette"),
        ("api/health.py", "import anyio"),
        ("api/__init__.py", "from .health import router"),
        ("application/__init__.py", "from .health import liveness"),
        ("api/health.py", "from app.application import health"),
        ("api/health.py", "import app.application.health as health"),
        ("api/health.py", "from app.application.health import Literal"),
        (
            "api/health.py",
            "from app.contexts.identity.application.authenticate import AuthenticationDenied",
        ),
        ("application/health.py", "from app.contexts.identity.domain.principal import Principal"),
        ("application/health.py", "from app.shared.kernel.identifiers import PrincipalId"),
    ],
)
def test_residual_health_and_composition_boundary_rejects_unreviewed_imports(
    tmp_path: Path, source_path: str, statement: str
) -> None:
    source = tmp_path / source_path
    source.parent.mkdir(parents=True, exist_ok=True)
    source.write_text(statement, encoding="utf-8")
    with pytest.raises(AssertionError):
        assert_layer(source, tmp_path)


@pytest.mark.parametrize(
    "source_path,statement,allowed",
    [
        ("contexts/projects/domain/project.py", "from datetime import date", True),
        (
            "contexts/projects/domain/project.py",
            "from app.shared.kernel.identifiers import _OpaqueId",
            True,
        ),
        (
            "contexts/projects/application/project_projection.py",
            "from app.contexts.projects.domain.project import Project",
            True,
        ),
        (
            "contexts/projects/domain/project.py",
            "from app.contexts.projects.application.project_projection import project_summary",
            False,
        ),
        (
            "contexts/projects/domain/project.py",
            "from app.contexts.runs.domain.run import Run",
            False,
        ),
        (
            "contexts/projects/domain/project.py",
            "from app.shared.infrastructure.postgres.config import PostgresConfig",
            False,
        ),
        ("contexts/projects/domain/project.py", "import fastapi", False),
        (
            "contexts/projects/application/project_projection.py",
            "from app.contexts.spaces.domain.space import Space",
            False,
        ),
        (
            "contexts/projects/application/project_projection.py",
            "from app.shared.http.protected import router",
            False,
        ),
        ("contexts/projects/application/project_projection.py", "import pydantic", False),
        (
            "contexts/projects/__init__.py",
            "from app.contexts.projects.domain.project import Project",
            False,
        ),
        (
            "main.py",
            "from app.contexts.projects.application.project_projection import project_detail",
            False,
        ),
        ("contexts/projects/domain/unclassified.py", "pass", False),
    ],
)
def test_projects_context_edges(
    tmp_path: Path, source_path: str, statement: str, allowed: bool
) -> None:
    source = tmp_path / source_path
    source.parent.mkdir(parents=True, exist_ok=True)
    source.write_text(statement, encoding="utf-8")
    if allowed:
        assert_layer(source, tmp_path)
    else:
        with pytest.raises(AssertionError):
            assert_layer(source, tmp_path)
