---
name: esquie-fastapi-backend
description: Use for Python/FastAPI HTTP and persistence tasks where approved contracts, authorization, service adapters and failure behavior need verification.
---
# FastAPI backend
Apply Python core and Guardian first; actual OpenAPI and ADR govern paths, DTOs, auth and semantics. Do not expose or invent API operations, providers or infrastructure outside the ticket.

- Keep transport DTOs and framework dependencies in the API/adapter boundary. Domain/application use explicit ports and trusted identities; no claims/roles/IDs from caller treated as authority. Strictly validate request, response and object/operation scope; fail closed and authorize before scoped I/O. Do not reveal resource existence or exceptions beyond contract.
- Composition root wires trusted configuration and dependencies explicitly. Deny insecure defaults, arbitrary network destinations, ambient configuration/credential overrides, secret logs. Preserve contract headers/status/Problem, no-store where required, explicit CORS origin/method/header allowlist; CORS is not authorization. No fictional login/readiness.
- Choose sync/async endpoints and adapters consistent with actual driver per ADR; avoid blocking event loop, unbounded tasks and retry on uncertain effects. Enforce owned resources/cleanup, bounded deadlines and cancellation.
- Persist via parameter binding, explicit transaction and grants; migrations versioned under authorized owner, no destructive rollback on real data. Test locks/revocation, stale revision/lease/fence, idempotency/replay, rollback and scope with real disposable PostgreSQL TLS where needed, not SQLite/mock substitutes. Do not claim distributed exactly-once, failover or production security.
- Verify canonical versus served OpenAPI, malformed input/auth precedence, status/mime/headers, actual ASGI/Uvicorn and contract tests. In Agent Office review `backend/`, `contracts/openapi.yaml`, relevant ADRs and independent backend CI; no frontend imports.

Only synthetic fixtures and approved local test processes; no provider, credential provisioning or external side effects.

## Required design boundary
Hexagonal + DDD + Clean Code: FastAPI/Pydantic/driver types stop at adapters,
domain uses pure model/invariants, application exposes use cases and owns
outbound ports and transaction/authorization/effect policy. Map DTOs/rows via
explicit adapters rather than reuse transport schema as aggregate. Use
ubiquitous context language; rich entity/VO/aggregate only where rule requires,
simple projection for read-only CRUD. Clear names, cohesive functions,
specific safe errors and behavioral tests; no empty generic layer. Review
evidence by SHA, ADR-0018 exception only before code with human decision.
