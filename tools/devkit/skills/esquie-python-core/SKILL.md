---
name: esquie-python-core
description: Use on authorized Python implementation and review for typed domain logic, deterministic tests, error boundaries, and reproducible locked tooling.
---
# Python engineering
Read the project Python manifest, lock, architecture and test conventions before choosing versions or libraries. Do not install or unlock dependencies without approved provenance and review.

- Model domain state with explicit typed values, enums, dataclasses and small pure functions as appropriate; keep invariants at construction and transition. Prefer explicit validation and bounded values over implicit coercion; do not use float for money. Preserve immutable state and defensive snapshots at trust boundaries.
- Use typed ports/protocols and dependency injection for I/O. Keep domain free of ORM, web, network/LLM dependencies; application orchestrates. Validate external inputs at adapters, map exceptions to fixed safe categories, no raw payload, secrets or private data in errors/log/repr.
- Manage resource lifetime with context managers, explicit transaction ownership and cleanup; define timeouts, cancellation and fail-closed behavior. Treat retries and clock sources as domain decisions; don't assume network calls or concurrency are atomic.
- Use the project's formatter/linter, type checker, and test runner under locked versions. In Agent Office inspect `backend/pyproject.toml`, `backend/uv.lock`, `.github/workflows/backend-ci.yml`; use existing uv/Ruff/ty/pytest gates. Test positive, negative, malformed, boundary and transition cases through approved entrypoints with synthetic fixtures; coordinate BDD and TDD per QA skill. No fake RED, self-approval or release.

This skill is portable guidance; exact tool commands and architectural rules come from the approved target project.

## Python-specific standards

Use [PEP 8](https://peps.python.org/pep-0008/) for consistent style: snake_case
functions/variables/modules, PascalCase classes, UPPER_CASE constants when
appropriate, clear imports grouped stdlib/third-party/local, no wildcard imports.
Follow project formatting rather than invent a global length. Use
[PEP 20](https://peps.python.org/pep-0020/) as guidance toward explicit,
understandable implementations, [PEP 484](https://peps.python.org/pep-0484/)
type hints and [PEP 257](https://peps.python.org/pep-0257/) useful docstrings
for publicly consumed APIs, non-obvious domain invariants and ports; avoid
redundant per-trivial-method documentation. Use specific exceptions preserving
safe context (never raw credentials or information disclosure), no mutable
default arguments or unnecessary globals. Prefer stdlib where adequate;
justify third-party additions under review. Async only when I/O/driver fits,
not a blanket rule; context managers and owned cleanup, locked pyproject/uv
workflow. Check actual Agent Office Ruff configuration: E (pycodestyle errors),
F (Pyflakes), I (import sorting), UP (pyupgrade), B (Bugbear); line-length 100,
ty and pytest. These checks do not enforce all PEPs or prove design quality.

Hexagonal + DDD + Clean Code are mandatory (ADR-0018): domain stays
framework-free, entities/VO/aggregate where invariants require, application
owns ports/transaction, adapters translate external types. Use domain language,
cohesive responsibilities and simple explicit control flow; no generic
abstraction or mandatory function size. Evidence and exceptions follow
Guardian and QA, not lint score alone.
