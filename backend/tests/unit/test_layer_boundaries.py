"""Guard current package boundaries without adding a framework dependency."""

import ast
from importlib.util import resolve_name
from pathlib import Path
from sys import stdlib_module_names
from typing import Never

import pytest

APP = Path(__file__).resolve().parents[2] / "app"


# Reviewed source roles and explicit dependency direction; new roots require review.
_LAYER_PACKAGES = frozenset({"domain", "application", "api", "adapters", "workflows"})
_ROOT_MODULES = frozenset({"__init__.py", "config.py", "main.py", "space_composition.py"})
_PACKAGE_EDGES = {
    "domain": frozenset({"domain"}),
    "application": frozenset({"domain", "application"}),
    "api": frozenset({"domain", "application", "api"}),
    "adapters": frozenset({"domain", "application", "adapters"}),
    "workflows": frozenset({"domain", "application", "workflows"}),
    "__init__.py": frozenset(),
    "config.py": frozenset(),
    "main.py": _LAYER_PACKAGES,
    "space_composition.py": _LAYER_PACKAGES,
}
# These are modules, not packages: approve the precise name, not dotted descendants.
_ROOT_EDGES = {
    "main.py": frozenset({"app.config", "app.space_composition"}),
    "space_composition.py": frozenset({"app.config"}),
}
_HTTP_LIBRARIES = frozenset({"anyio", "fastapi", "pydantic", "starlette"})
_ADAPTER_LIBRARIES = frozenset({"cryptography", "jwt", "psycopg"})
_EXTERNAL = {
    "api": _HTTP_LIBRARIES,
    "adapters": _ADAPTER_LIBRARIES,
    "main.py": _HTTP_LIBRARIES | _ADAPTER_LIBRARIES,
    "space_composition.py": _HTTP_LIBRARIES | _ADAPTER_LIBRARIES,
    # No third-party workflow runtime yet; a reviewed dependency needs an explicit edge.
}


def _reject(source: Path, reason: str, line: int = 0) -> Never:
    """Fixed category, bounded repo-relative source, no inspected source/trace echo."""
    raise AssertionError(f"{source.as_posix()[:160]}:{line}: {reason[:160]}") from None


def _source_role(source: Path) -> str:
    parts = source.parts
    if len(parts) == 1 and parts[0] in _ROOT_MODULES:
        return parts[0]
    if len(parts) >= 2 and parts[0] in _LAYER_PACKAGES:
        return parts[0]
    _reject(source, "Unclassified Python source")


def _allowed(role: str, module: str) -> bool:
    parts = module.split(".")
    if parts[0] != "app":
        return parts[0] in stdlib_module_names or parts[0] in _EXTERNAL.get(role, ())
    if len(parts) < 2:
        return False  # bare app can hide attributes/imports without a boundary
    return parts[1] in _PACKAGE_EDGES[role] or module in _ROOT_EDGES.get(role, ())


def _import_targets(tree: ast.AST, source: Path) -> list[tuple[int, str]]:
    # Both a normal module and package __init__ resolve relative to containing package.
    package = ".".join(("app", *source.parent.parts))
    result: list[tuple[int, str]] = []
    for node in ast.walk(tree):  # includes function-local and TYPE_CHECKING imports
        if isinstance(node, ast.Import):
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
            if module == "app":
                # 'from app import adapters as x' imports an explicit app namespace.
                result.extend((node.lineno, f"app.{alias.name}") for alias in node.names)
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
    for line, module in _import_targets(tree, source):
        if not _allowed(role, module):
            _reject(source, f"Forbidden static dependency: {module[:100]}", line)


def assert_tree(root: Path) -> None:
    if root.is_symlink() or not root.is_dir():
        _reject(Path("app"), "Missing or unsafe application root")
    required = [root / name for name in _ROOT_MODULES]
    required.extend(root / layer / "__init__.py" for layer in _LAYER_PACKAGES)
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
        ("domain/example.py", "from app.space_composition import load_space_services"),
        ("application/example.py", "import app.space_composition as service"),
        ("domain/example.py", "from app import space_composition as service"),
        ("application/example.py", "from .. import space_composition as service"),
        ("api/example.py", "from app.adapters.postgres_read import PostgresReadRepository"),
        ("api/__init__.py", "from .. import adapters as db"),
        ("adapters/example.py", "from app import workflows"),
        ("workflows/example.py", "from app.adapters import postgres_runs"),
        ("domain/example.py", "import app.unknown"),
        ("application/example.py", "from app import unknown as helper"),
        ("domain/example.py", "from app.domainish import Value"),
        ("api/example.py", "import app.unknown"),
        ("domain/example.py", "import app"),
        ("application/example.py", "from app import *"),
        ("domain/example.py", "from app.domain import *"),
        ("domain/example.py", "from app.application import authenticate"),
        ("domain/example.py", "from ..application import authenticate"),
        ("application/example.py", "from app import adapters as db"),
        (
            "application/example.py",
            "from typing import TYPE_CHECKING\nif TYPE_CHECKING:\n    from app import adapters",
        ),
        ("adapters/example.py", "from app.api import spaces"),
        ("domain/example.py", "import psycopg"),
        ("application/example.py", "from pydantic import BaseModel"),
        ("config.py", "from app.adapters import postgres_read"),
        ("__init__.py", "from app import main"),
        ("unclassified/example.py", "import os"),
        ("unknown.py", "import os"),
        ("api/example.py", "from app import config"),
        ("api/example.py", "import psycopg"),
        ("adapters/example.py", "from fastapi import Request"),
        ("workflows/example.py", "import jwt"),
        ("config.py", "import fastapi"),
        ("application/example.py", "from ... import app"),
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
        ("domain/example.py", "from app.domain.identifiers import PrincipalId as Actor"),
        ("domain/example.py", "from .identifiers import PrincipalId"),
        ("domain/__init__.py", "from . import identifiers"),
        ("application/ports/__init__.py", "from ...domain.run import Run"),
        ("application/example.py", "from app import domain"),
        ("application/example.py", "from app.application.ports import runs"),
        ("application/example.py", "from collections.abc import Generator"),
        ("api/example.py", "from fastapi import Request\nfrom pydantic import BaseModel"),
        ("api/example.py", "import anyio\nfrom starlette.types import ASGIApp"),
        ("api/example.py", "from app.application.ports.runs import RunPermission"),
        (
            "adapters/example.py",
            "from cryptography.hazmat.primitives.asymmetric.rsa import RSAPublicKey",
        ),
        ("adapters/example.py", "import psycopg\nfrom psycopg.rows import tuple_row\nimport jwt"),
        ("workflows/example.py", "from app.application import durable_runs"),
        ("main.py", "from app.api import health\nfrom app import config, space_composition"),
        (
            "space_composition.py",
            "from app.adapters import postgres_read\n"
            "from app.application.get_space import GetSpace",
        ),
        ("config.py", "from dataclasses import dataclass\nfrom urllib.parse import urlsplit"),
        ("__init__.py", '"""Root namespace."""'),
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


def test_boundary_tree_checks_every_classified_module(tmp_path: Path) -> None:
    for name in ("domain", "application", "api", "adapters", "workflows"):
        package = tmp_path / name
        package.mkdir()
        (package / "__init__.py").write_text("", encoding="utf-8")
    for name in ("__init__.py", "config.py", "main.py", "space_composition.py"):
        (tmp_path / name).write_text("", encoding="utf-8")
    assert_tree(tmp_path)
    nested = tmp_path / "api" / "nested"
    nested.mkdir()
    source = nested / "__init__.py"
    source.write_text("from app.adapters import postgres_runs", encoding="utf-8")
    with pytest.raises(AssertionError):
        assert_tree(tmp_path)
    source.write_text("from app.application import durable_runs", encoding="utf-8")
    assert_tree(tmp_path)
    (tmp_path / "unknown.py").write_text("import os", encoding="utf-8")
    with pytest.raises(AssertionError):
        assert_tree(tmp_path)
