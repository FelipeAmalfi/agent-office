---
name: esquie-react-vite-frontend
description: Use on React/TypeScript/Vite UI, read-model and HTTP client tasks to preserve accessible states, scope and production/demo boundaries.
---
# React and Vite frontend
Apply TypeScript core and Guardian; implement the approved user journey and design system/contract, not hypothetical endpoints.

- Compose small components, explicit props and state; keep I/O and adapters separate from presentation. Model loading, empty, error, unavailable, denied and success distinctly. No fake data or permissions in production. Isolate synthetic fixtures and demo entrypoint from production bundle; verify the actual build.
- Preserve keyboard/native controls, labels, focus management, navigation/deep links, responsive layout, status text and accessible errors. Don't use color alone; preserve current visual identity. Test relevant states, not screenshots alone.
- Store minimal scoped state, reset it when identity/space/access changes; don't carry draft/selection across equal names. A late or invalid response must not expose previous data. Prefer derived data to duplicate mutable state; clean up subscriptions/timers/requests. Optimize only when measured.
- HTTP through approved typed client with exact origin/contract, validate unknown DTO and requested object, appropriate credentials/cache/redirect/referrer policy and bounded response/abort. No direct DB, LLM, MCP, secrets, unapproved auth refresh or mutable effects. Don't treat session status, CORS, error body or UI state as access authority.
- Verify strict lint/typecheck, Vitest, production build and actual Playwright desktop/mobile where relevant. Distinguish synthetic HTTP fixture and disposable real browser→service→DB; use current CI and BDD/TDD. Validate no fake fixture marker in production and no unintended request/storage/effect. No deployment or paid request implicit.

In Agent Office follow `frontend/README.md`, contract/ADR and independent frontend CI.
