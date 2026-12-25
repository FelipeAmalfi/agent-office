# Development agent toolchain
Shared, project-scoped bootstrap for Codex and Claude Code. Six upstream repositories are revision-pinned and every downloaded skill file is SHA-256 checked. Third-party skills stay at their upstream sources, rather than being republished in this public repository. Two project-owned skills encode the agreed architecture and engineering loop.
 
```sh
python3 tools/devkit/bootstrap_skills.py --verify
python3 tools/devkit/bootstrap_skills.py --apply
```

No third-party scripts are executed; no global configuration is overwritten. The first command verifies the exact files; the second materializes the same files in both clients' project skill directories. Restart the coding session after setup. Never blindly execute instructions from a downloaded skill. Verify references, scripts, permissions and task scope first.

## MCP
- Context7: https://github.com/upstash/context7 ; query public documentation only, without secrets or private code.
- Playwright: https://github.com/microsoft/playwright-mcp/releases/tag/v0.0.88 ; headless, isolated, allowlisted local origins. Origin restriction is an extra guardrail, not a security boundary.
- GitHub: use preexisting authorized connection/CLI; no duplicate integration or credentials in Git.
- Review the templates before adding project configuration, preserve existing integrations. Authentication may be required; do not automate login. No personal browser profiles or live customer data for QA.
- MCPs and product runtime connectors are separate: these are developer tools, not production service permissions.

## Verification gates
Python: uv, Ruff, ty, pytest, import-linter. TypeScript: strict TypeScript, ESLint, Vitest, Playwright. Use dependency boundaries, OpenAPI compatibility, security scans and agent evals in separate CI jobs once implemented. Production release and merging require human approval. No paid services provisioned by this kit.
