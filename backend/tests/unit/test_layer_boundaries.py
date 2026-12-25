"""Guard current package boundaries without adding a framework dependency."""

import ast
from importlib.util import resolve_name
from pathlib import Path
from sys import stdlib_module_names

APP = Path(__file__).resolve().parents[2] / "app"


def imports(path: Path) -> set[str]:
    package = ".".join(("app", *path.relative_to(APP).parent.parts))
    result = set()
    for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
        if isinstance(node, ast.Import):
            result.update(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            module = node.module or ""
            if node.level:
                module = resolve_name("." * node.level + module, package)
            if module:
                result.add(module)
                result.update(f"{module}.{alias.name}" for alias in node.names)
    return result


def test_application_and_domain_do_not_depend_on_outer_layers() -> None:
    for layer, forbidden in {
        "domain": (
            "app.api",
            "app.application",
            "app.adapters",
            "app.workflows",
            "app.main",
            "app.config",
        ),
        "application": ("app.api", "app.adapters", "app.workflows", "app.main", "app.config"),
        "adapters": ("app.api", "app.main"),
        "workflows": ("app.api", "app.main"),
    }.items():
        for path in (APP / layer).rglob("*.py"):
            for module in imports(path):
                if layer in {"domain", "application"}:
                    assert module.split(".")[0] in stdlib_module_names | {"app"}, (path, module)
                assert not any(
                    module == prefix or module.startswith(prefix + ".") for prefix in forbidden
                ), (path, module)
