# Development agent toolchain
Shared, project-scoped bootstrap for Codex and Claude Code. Six upstream repositories are revision-pinned and every downloaded skill file is SHA-256 checked. Third-party skills stay at their upstream sources, rather than being republished in this public repository. Seven project-owned skills encode architecture, engineering/QA and two explicit stack profiles (16 upstream + 7 project sources in the lock, 23 total). A locked source is not an installed, activated or evaluated skill.
 
```sh
python3 tools/devkit/bootstrap_skills.py --verify
python3 tools/devkit/bootstrap_skills.py --apply
```

No third-party scripts are executed; no global configuration is overwritten. The first command verifies the exact files; the second materializes the same files in both clients' project skill directories. Restart the coding session after setup. Never blindly execute instructions from a downloaded skill. Verify references, scripts, permissions and task scope first.

## First-party profile catalog (AO-018)

The project-owned, portable guidance lives in [`skills/`](skills), grouped by purpose rather than an assistant name. The canonical sources and neutral globally unique client IDs are separate:
[`project-skills.json`](project-skills.json) is a finite, versioned source catalog
for the **development crew**, not an Agent Office product-skill registry.
Choose an explicit approved profile for the assigned ticket; do not infer
trust, permissions or a stack from file names or model output.

| Grouped source (under `tools/devkit/skills/`) | Neutral client ID |
|---|---|
| [`core/architecture-guardian/SKILL.md`](skills/core/architecture-guardian/SKILL.md) | `architecture-guardian` |
| [`core/bdd-tdd-qa/SKILL.md`](skills/core/bdd-tdd-qa/SKILL.md) | `bdd-tdd-qa` |
| [`core/engineering-loop/SKILL.md`](skills/core/engineering-loop/SKILL.md) | `engineering-loop` |
| [`languages/python-core/SKILL.md`](skills/languages/python-core/SKILL.md) | `python-core` |
| [`backend/fastapi/SKILL.md`](skills/backend/fastapi/SKILL.md) | `fastapi-backend` |
| [`languages/typescript-core/SKILL.md`](skills/languages/typescript-core/SKILL.md) | `typescript-core` |
| [`web/react-vite/SKILL.md`](skills/web/react-vite/SKILL.md) | `react-vite-frontend` |

| Profile | Core (ordered) | Language | Framework/platform | Evidence |
|---|---|---|---|---|
| `python-fastapi` | architecture guardian, BDD/TDD QA, engineering loop | Python core | FastAPI backend | `backend/pyproject.toml` |
| `typescript-react-vite` | same | TypeScript core | React/Vite frontend | `frontend/package.json` |

Run the offline verifier with Python 3.11+ from the repository root:

```sh
python3 -B tools/devkit/verify_project_skills.py --profile python-fastapi
python3 -B tools/devkit/verify_project_skills.py --profile typescript-react-vite
python3 -B -m unittest discover -s tools/devkit/tests -p 'test_*.py' -v
```

This checks static approved profile composition, source metadata, exact local
project SHA-256s and allowlisted manifest evidence. It rejects malformed or
ambiguous catalog/lock entries, invalid paths/symlinks/extra skill files,
cycles and unsupported profiles, with fixed errors. It reads from a trusted
checkout; it is not a filesystem sandbox against concurrent hostile writes,
a signature/authenticity system, a semantics/eval engine, or a permission
grant. Upstream entries are checked as metadata only; no network or skill
content is executed. A change to the catalog, lock, allowlist or skill source
still requires Git review, exact evidence and human decision. These are manual
offline checks; no new required status check or CI workflow is introduced.

**Roadmap, not selectable:** Android/Kotlin/Compose, iOS/Swift/SwiftUI,
React Native/TypeScript and Flutter/Dart (mobile), Node/TypeScript/NestJS,
Java/Kotlin/Spring, .NET/ASP.NET Core, Go HTTP (backend), Next.js/React (web).
Refine each only with approved stack ADR, source/license review, specific
platform and negative-test evidence, and human review. They do not have
skill files, lock entries, proved coverage or profile selection here.

Mandatory engineering standard: [ADR-0018](../../docs/adr/0018-hexagonal-ddd-clean-code.md), Hexagonal + DDD + Clean Code proportional to the domain/flow. Python skill cites PEPs and actual project lint configuration, not blanket PEP enforcement. Guardian and QA review concrete evidence; no artificial layers for trivial UI/CRUD.

The first-party project lock has an explicit relative source `path` under
`tools/devkit/skills/`; catalog paths are repository-relative and the canonical
mapping is shared by offline verifier and bootstrap. The local resolver rejects
unreviewed paths/extra groups/links and verifies the hash/frontmatter before
any download; upstream pinned entries and archive acquisition are unchanged.
The bootstrap's `--verify`/`--apply` can download upstream sources; neither was
run for AO-018. The existing client integration projects grouped sources to
flat `.agents/skills/<neutral-id>/SKILL.md` and
`.claude/skills/<neutral-id>/SKILL.md` directories (one globally unique ID),
preserving the established client layout. This does not assert that a client
cannot discover nested layouts. Actual install, discovery/activation and model
evaluation remain separate, untested here. The source hierarchy is not copied
into client directories. Existing differing content or symlink is refused,
not overwritten; identical content is preserved. Legacy installed prefixed entries (including files, directories and dangling
links) are not renamed or removed. `--apply` refuses if any of the seven
retired names is present in either client root, before acquisition/staging
or write; a separate reviewed manual/authorized migration is required.
`--verify` does not materialize and is not blocked by legacy entries. This
preflight is for a trusted checkout, not a race-proof filesystem sandbox. No user
filesystem, account, repo or product package rename.

Evidence and BDD scenarios: [AO-018](evidence/AO-018.md).

## MCP
- Context7: https://github.com/upstash/context7 ; query public documentation only, without secrets or private code.
- Playwright: https://github.com/microsoft/playwright-mcp/releases/tag/v0.0.88 ; headless, isolated, allowlisted local origins. Origin restriction is an extra guardrail, not a security boundary.
- GitHub: use preexisting authorized connection/CLI; no duplicate integration or credentials in Git.
- Review the templates before adding project configuration, preserve existing integrations. Authentication may be required; do not automate login. No personal browser profiles or live customer data for QA.
- MCPs and product runtime connectors are separate: these are developer tools, not production service permissions.

## Verification gates
Python: uv, Ruff, ty, pytest, import-linter. TypeScript: strict TypeScript, ESLint, Vitest, Playwright. Use dependency boundaries, OpenAPI compatibility, security scans and agent evals in separate CI jobs once implemented. Production release and merging require human approval. No paid services provisioned by this kit.
