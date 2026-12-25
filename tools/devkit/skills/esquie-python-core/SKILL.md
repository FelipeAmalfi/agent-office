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
