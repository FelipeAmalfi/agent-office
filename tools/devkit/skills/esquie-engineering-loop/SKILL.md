---
name: esquie-engineering-loop
description: Execute an approved development issue using spec-driven development, independent review, and QA.
---
# Engineering loop
Read issue, spec, acceptance criteria, ADRs, and AGENTS.md. Ask about unresolved scope, never invent requirements.
1. Product/design review and contract before implementation.
2. Work on an isolated branch; make small reversible changes, add tests.
3. Run lint, types, unit, contract, integration and relevant E2E gates; keep evidence.
4. Independent reviewer and QA evaluate diff/acceptance. Correct at most 3 iterations unless explicitly authorized; halt on repeated failure, risk, budget or timeout.
5. Open PR with evidence and tradeoffs; human reviews merge/release. Never bypass protected checks, self-approve, use private production credentials, or deploy automatically.
