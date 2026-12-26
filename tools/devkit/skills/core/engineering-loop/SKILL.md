---
name: engineering-loop
description: Use on an authorized engineering ticket for spec-driven delivery, isolated branches, independent QA and evidence-based review.
---
# Engineering loop

1. Read approved task, current base, AGENTS, spec, ADR and contract. Confirm paths, budget, status, dependency and explicit scope. Ask or block only when needed; do not invent requirements.
2. Product and QA co-design behavior before Dev, following `bdd-tdd-qa`; architecture Guardian verifies invariants, boundaries and risk. Use the selected stack skills only when relevant.
3. Work in isolated branch/worktree. Reproduce meaningful RED, implement minimal GREEN, refactor, rerun. Preserve prior cases/negative assertions. Record command, observed result, environment and exact head; distinguish historical from current proof.
4. Run appropriate locked lint/types/unit/contract/real integration/E2E checks using authorized fixtures. Independent Guardian, QA, AppSec and AI Judge assess exact SHA; missing evidence blocks, rework uses regression RED. Correct at most three cycles or escalate for decision.
5. Open draft PR with traceability, risk, limitations, no self-approval; only the human maintainer decides merge/release. After confirmed merge, coordinator selects the next authorized Ready ticket; no infinite polling, secret reuse, deploy, paid call or self-promoted policy.

In Agent Office follow `docs/engineering-crew.md`, `docs/quality.md`, `docs/behavior-catalog.md`, `docs/git-flow.md` and `AGENTS.md`.

## Mandatory architecture and quality
For each applicable ticket, record context/ownership, domain invariant and
aggregate/VO when justified, inward dependences, explicit effects/transaction
and port mapping (Hexagonal + DDD). Review Clean Code by actual clarity,
cohesion, typed safe errors and behavioral tests. No arbitrary length metrics,
cosmetic refactors or invented layers on CRUD/UI. Keeper of architecture
reviews pre-code, QA prepares negative fixtures, Judge checks evidence; necessary
deviation is a scoped ADR with human approval before implementation, not an
author exception. Apply SOLID per ADR: SRP cohesive responsibility; OCP approved extension
through ports/composition; LSP contract-preserving substitutions (including
error, cancellation and invariant tests); ISP focused consumer contracts;
DIP inward abstractions. No speculative or trivial interfaces. Relevant
violations require evidence and REWORK. See `docs/adr/0018-hexagonal-ddd-clean-code.md`.
Agent Office's global feature pause permits only architecture audit/refactors
and indispensable gate corrections until approved changes are merged into
develop, resolution verified and the maintainer confirms resumption.
