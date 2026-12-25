---
name: esquie-bdd-tdd-qa
description: Use to co-design observable acceptance before code, prepare meaningful synthetic tests, reproduce regressions and independently verify test evidence.
---
# BDD acceptance and TDD evidence

Before Dev changes behavior, co-design with Product and Guardian:
- Map each requirement and stable scenario ID to Given (state, actor, scope, fixture), When (one stimulus or transition), Then (observable result and forbidden effects). Add positives, negatives, boundaries, transitions, failure modes; justify N/A. An assertion about absence of I/O, write, leak, stale state or duplicate effect should check that absence.
- Select unit/contract/adapter/integration/E2E proof by risk. AAA or GWT equivalent in unit tests. Verify the actual entrypoint when scoped; distinguish fake/mocks from real service/browser/database with synthetic fixtures. Do not introduce a BDD framework just for naming.
- Deliver test-first patch/handoff in isolation. Dev runs it against old behavior: RED must fail because required behavior is missing, not because dependencies/import/setup fail. Then minimal GREEN, refactor and rerun relevant gates. Rework begins with a focused regression; docs/spike-only may justify executable N/A. Never invent past RED or weaken old assertions to get GREEN.
- Independent QA on final SHA validates requirement → scenario → locator → evidence, scope and machine results; record commands, counts, environment, failures, limitations, non-executed checks and head/base. Tests passing is not full coverage or safety. Use no real private data, live external effects or credential dumps. Missing required proof blocks.

In Agent Office use `docs/behavior-catalog.md`, `docs/quality.md`, `docs/quality-judge.md` and `docs/engineering-lessons.md`.
