# Cross-application CI guardrails (AO-013)

Five stable, independent PR jobs run without path filters. They use `pull_request`, read-only contents permissions, no persisted checkout credentials, no repository secrets, no deployment and no automatic merge. Merge remains a human decision.

| Job | Scope |
| --- | --- |
| contracts-gate | Canonical `contracts/openapi.yaml` is OpenAPI 3.1, validated with the dated official schema (digest pinned), local references, operation IDs and schema metadata. |
| architecture-gate | Frontend/backend remain separate; Python and TypeScript AST checks validate static import and resource references and manifest placement. Runs synthetic positive/negative tests. |
| security-gate | Rejects sensitive paths, selected private-data patterns, unsafe workflow privileges, unpinned actions and unsafe event evaluation; Gitleaks scans the checkout and full history reachable from PR HEAD. |
| dependency-gate | Checks committed manifest/lock pairing, exact versions, artifact hashes and approved registries; OSV scans CI and application locks for known vulnerabilities. No application lock is explicitly NOT APPLICABLE only when its corresponding manifest is absent. |
| git-flow-gate | Checks PR branch category and target: ticketed features/fixes/docs/chore to develop, release/hotfix to main, direct main-to-develop backmerge only when head, base and event repository ID and full name match. Fork main and auxiliary backmerge branches are rejected. This is not branch ancestry or merge-method enforcement: the reviewer and Felipe must verify the route, select merge commit for main/backmerge or squash for other develop PRs, and confirm the result. See [Git Flow](../../docs/git-flow.md). |

## Reproduce
Run Python 3.12 with the isolated CI-only wheel lock in `requirements.txt`; use the same flags and exact tool URLs/digests from the workflow. `python -B -m unittest discover -s tools/ci -p 'test_*.py' -v` runs the deterministic tests. The workflow verifies the TypeScript compiler tarball and invokes the JavaScript tests against its extracted parser; it does not run application code or npm install hooks. Run CLI scanners with the workflow's pinned binary and flags. Do not print or upload raw scanner logs or real diagnostic credentials. Investigate failures locally with authorized access. A network failure, digest mismatch or scanner error is a failed gate, not a successful scan.

## Trust boundary and limitations
These gates reduce risk; they do not prove a repository is leak-free or applications are secure. The pattern scanner cannot recognize arbitrary private business content, custom tokens or encoded data; Gitleaks only detects supported patterns in the fetched history/snapshot, not external systems or unreachable Git objects. Never put real private information, credentials, dumps or logs in the public repo; use synthetic fixtures. OSV relies on public known advisory coverage and lockfile parsing; no vulnerability result is not proof of safety. Runtime auth, access control, redaction, HITL, data retention, and network egress remain mandatory product design and testing work. Dynamic/computed import targets, runtime behavior, semantic OpenAPI compatibility and app-level build/lock consistency need app CI and architecture review.

These workflows and the guardrail implementation are themselves review-sensitive code: a malicious PR can change its own checks. Require independent review of guardrail and workflow changes and enable protections only after these exact check names run successfully in GitHub. Continue requiring the independent backend/frontend CI checks as available. Branch configuration, release approvals and merge authorization remain outside this PR.

## Verified upstream references
- [GitHub Actions secure use](https://docs.github.com/en/actions/reference/security/secure-use)
- [Checkout v4.2.2](https://github.com/actions/checkout/releases/tag/v4.2.2), [Setup Python v5.6.0](https://github.com/actions/setup-python/releases/tag/v5.6.0)
- [Official OpenAPI 3.1 schema](https://spec.openapis.org/oas/3.1/schema/2025-09-15)
- [TypeScript 6.0.3 metadata](https://registry.npmjs.org/typescript/6.0.3)
- [Gitleaks v8.30.1 release and checksums](https://github.com/gitleaks/gitleaks/releases/expanded_assets/v8.30.1)
- [OSV Scanner v2.8.1 release](https://github.com/google/osv-scanner/releases/expanded_assets/v2.8.1), [OSV source scanning](https://google.github.io/osv-scanner/usage/scan-source/)
- CI Python dependency artifacts: official PyPI per-version metadata; exact wheel digests in the lock.

### Reviewed digest exception
The scanner retains its default rules. The only project exception is three public SHA-256 artifact digests in `tools/devkit/skills-lock.json`, independently verified byte-for-byte against `vercel-labs/agent-skills` commit `18e8440f8e9eebe072fe1617bf19af957e942a97`, files `skills/react-best-practices/rules/async-api-routes.md`, `js-cache-property-access.md` and `server-auth-actions.md`. It requires exact rule, path and secret match (AND); no broad exclusions. Real scanner tests exercise changed values, another path and a merge-only finding removed later. Diagnostics omit values and identify finding locations via path digests. All CI lock artifacts have an independent exact digest preflight before pip; dependency gates validate lock format/declared registry and digest syntax, not every artifact's actual integrity (app CI must enforce frozen lock/install and sync). Public PR scans detect already-published content; they are not a pre-push prevention guarantee. Review changes to the allowlist, CI lock and preflight independently.
