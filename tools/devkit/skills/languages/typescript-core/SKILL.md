---
name: typescript-core
description: Use on TypeScript implementation or review for strict types, runtime decoding, deterministic state, scoped async behavior and locked build gates.
---
# TypeScript engineering

- Typecheck with actual project config. Prefer narrow discriminated unions, exhaustive branches, branded/opaque identifiers when appropriate, readonly domain values and precise typed DTOs. Do not silence errors using unchecked casts, nonnull assertions or any; types are not runtime validation.
- At a trust boundary accept unknown, validate shape, own fields, bounded strings/arrays, canonical IDs and numeric ranges, discriminants and scope before rendering/using. Reject invalid list rather than hide corrupt rows where contract requires; use defensive validated snapshots. Avoid implicit coercion and truthy defaults. No raw error/payload echo.
- Use explicit stable scope keys; reject stale responses, cancel owned requests on context changes/unmount and avoid duplicate or unsafe retries. Separate auth denial from other errors without exposing private resource existence. Do not persist tokens or private data unless approved.
- Use installed/pinned toolchain and dependency lock, no arbitrary new package/scripts. In Agent Office inspect `frontend/package.json`, root `package-lock.json` (workspace frontend/design-system; independent package manifests), `frontend/tsconfig.json` and frontend/design-system CI. Use public design-system exports for visual primitives; add new visual tokens and icons there before feature consumption after migration (ADR-0020). Run strict lint/type/unit/build gates and integration/E2E where applicable, QA test-first using synthetic malformed and valid examples; record exact SHA/limitations.
- Keep frontend and backend builds separate; no import of backend implementation/secret. Contract is the only shared interface.

Match approved stack conventions; this skill does not determine framework or permission, and no tool execution is implicit.

## Required design boundary
Hexagonal + DDD + Clean Code proportional to feature: use domain language,
typed value objects/discriminants where invariants matter; application/feature
owns read/action port, adapter translates unknown DTO and provider/output.
Keep business rules out of UI/HTTP implementation, don't force aggregates into
simple view models or CRUD. Use intention-revealing names, cohesive functions,
explicit safe errors/effects and readable tests; avoid artificial wrappers
and arbitrary length/coverage metrics. ADR-0018 applies with evidence-focused review.
