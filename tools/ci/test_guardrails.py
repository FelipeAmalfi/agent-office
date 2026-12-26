"""Synthetic positive and negative checks; never include real credentials or personal records."""
import json
import unittest

from guardrails import (
    architecture_errors, contract_errors, dependency_errors, load_yaml,
    route_error, security_errors, valid_cpf, workflow_errors,
)

SAMPLE = {
    "openapi": "3.1.0", "info": {"title": "Synthetic", "version": "1.0.0"},
    "paths": {"/items/{id}": {"get": {
        "operationId": "getItem",
        "parameters": [{"name": "id", "in": "path", "required": True, "schema": {"type": "string"}}],
        "responses": {"200": {"description": "ok"}},
    }}},
}
# Unit fixture focuses on project lint; actual downloaded official schema is tested in CI.
SCHEMA = {"type": "object", "required": ["info", "paths"]}
REQ = "demo==1.0.0 --hash=sha256:" + "a" * 64
ACTION_REF = "actions/checkout@" + "a" * 40
SAFE_WORKFLOW = {"on": {"pull_request": None}, "permissions": {"contents": "read"},
                 "jobs": {"check": {"steps": [{"uses": ACTION_REF, "with": {"persist-credentials": False}}]}}}


class ContractsTest(unittest.TestCase):
    def test_valid(self):
        self.assertEqual(contract_errors(SAMPLE, SCHEMA), [])

    def test_duplicate_operation(self):
        data = json.loads(json.dumps(SAMPLE))
        data["paths"]["/other"] = data["paths"]["/items/{id}"]
        self.assertTrue(contract_errors(data, SCHEMA))

    def test_bad_version_path_ref(self):
        for changed in [
            {"openapi": "2.0"},
            {"info": {"title": "test", "version": "latest"}},
            {"paths": {"missing-slash": {"get": {"operationId": "x"}}}},
            {"components": {"schemas": {"x": {"$ref": "https://example.com/schema"}}}},
            {"components": {"schemas": {"x": {"$ref": "#/missing"}}}},
        ]:
            self.assertTrue(contract_errors({**SAMPLE, **changed}, SCHEMA))

    def test_duplicate_yaml(self):
        with self.assertRaises(Exception):
            load_yaml("paths: {}\npaths: {}")


class ArchitectureTest(unittest.TestCase):
    def test_apps_separate(self):
        self.assertEqual(architecture_errors(
            {"backend/app/x.py": "from app.domain import X\n# import frontend"},
            ["backend/app/x.py", "frontend/package.json", "backend/pyproject.toml"]), [])

    def test_cross_imports_resources_and_manifests(self):
        for source in ("import frontend.lib", "from frontend import x",
                       'importlib.import_module("frontend.x")', 'open("../frontend/file")'):
            self.assertTrue(architecture_errors({"backend/app/x.py": source}, ["backend/app/x.py"]))
        for manifest in ("package.json", "backend/package.json", "frontend/pyproject.toml", "backend/sub/package.json", "frontend/sub/uv.lock"):
            self.assertTrue(architecture_errors({}, [manifest]))


class SecurityTest(unittest.TestCase):
    def test_positive(self):
        self.assertEqual(security_errors(
            {"frontend/.env.example": "VITE_API_BASE_URL=http://localhost:8000\n",
             "demo.json": 'email_address: sample@example.com'},
            ["frontend/.env.example", "demo.json"]), [])
        self.assertEqual(workflow_errors("workflow", SAFE_WORKFLOW), [])

    def test_sensitive_paths(self):
        for name in (".env", "backend/.env.production", ".claude/settings.local.json",
                     "private.key", "customer-export.csv", "dump.sql", "run.log", "data.sqlite3",
                     ".gitleaksignore", "backend/osv-scanner.toml", ".envrc", ".aws/credentials", ".ssh/known_hosts"):
            self.assertTrue(security_errors({}, [name]))

    def test_private_patterns(self):
        # Build synthetic patterns at runtime so the source itself contains no sample secret.
        sample_key = "-" * 5 + "BEGIN " + "PRIVATE" + " KEY" + "-" * 5
        sample_email = "email_address: " + "fake" + "@" + "nonreserved" + ".org"
        sample_token = "Authorization: " + "Bearer " + "A" * 30
        # Synthetic digit sequence generated in memory, not a copied identifier.
        digits = "123456780"
        for n in range(9, 11):
            digits += str((sum(int(digits[i]) * (n + 1 - i) for i in range(n)) * 10 % 11) % 10)
        self.assertTrue(valid_cpf(digits))
        sample_id = ".".join((digits[:3], digits[3:6], digits[6:9])) + "-" + digits[9:]
        for data in (sample_key, sample_email, sample_token, sample_id):
            found = security_errors({"synthetic.txt": data}, ["synthetic.txt"])
            self.assertTrue(found)
            self.assertNotIn(data, str(found))

    def test_workflow_rejected(self):
        for unsafe in [
            {**SAFE_WORKFLOW, "on": ["pull_request_target"]},
            {**SAFE_WORKFLOW, "permissions": {"contents": "write"}},
            {**SAFE_WORKFLOW, "jobs": {"check": {"steps": [{"uses": "actions/checkout@v4"}]}}},
            {**SAFE_WORKFLOW, "jobs": {"check": {"steps": [{"uses": ACTION_REF}]}}},
            {**SAFE_WORKFLOW, "jobs": {"check": {"steps": [{"run": "curl https://example.com | bash"}]}}},
            {**SAFE_WORKFLOW, "jobs": {"check": {"steps": [{"run": "npm exec tool@latest"}]}}},
            {**SAFE_WORKFLOW, "jobs": {"check": {"steps": [{"env": {"TOKEN": "$" + "{{ secrets.FOO }}"}}]}}},
            {**SAFE_WORKFLOW, "jobs": {"check": {"steps": [{"run": "$" + "{{ github.event.pull_request.title }}"}]}}},
            *[{**SAFE_WORKFLOW, "jobs": {"check": {"steps": [{"run": "$" + "{{ " + expr + " }}"}]}}} for expr in ("github.head_ref","github.ref_name","github[\'event\']","inputs.payload","env.payload","matrix.value")],
        ]:
            self.assertTrue(workflow_errors("workflow", unsafe))


class GitFlowTest(unittest.TestCase):
    def event(self, head, base):
        repo = {"id": 123, "full_name": "example/agent-office"}
        return {
            "repository": dict(repo),
            "pull_request": {
                "head": {"ref": head, "repo": dict(repo)},
                "base": {"ref": base, "repo": dict(repo)},
            },
        }

    def test_approved_routes(self):
        for head, base in [
            ("feat/AO-100-codex-api", "develop"),
            ("fix/AO-101-claude-shell", "develop"),
            ("docs/AO-010-agent-engineering-playbook", "develop"),
            ("docs/AO-014-merge-policy", "develop"),
            ("chore/AO-013-codex-ci-guardrails", "develop"),
            ("release/1.2.3", "main"),
            ("hotfix/AO-900-codex-auth", "main"),
            ("main", "develop"),
        ]:
            with self.subTest(head=head, base=base):
                self.assertIsNone(route_error(self.event(head, base)))

    def test_reject_wrong_routes(self):
        for head, base in [
            ("feat/AO-100-codex-api", "main"),
            ("release/1.2.3", "develop"),
            ("hotfix/AO-900-codex-auth", "develop"),
            ("backmerge/AO-901-release-1.2.3", "main"),
            ("backmerge/AO-901-release-1.2.3", "develop"),
            ("unrecognized", "develop"), ("develop", "main"),
            ("main", "main"), ("Main", "develop"),
            ("refs/heads/main", "develop"), ("main", "Develop"),
        ]:
            with self.subTest(head=head, base=base):
                self.assertIsNotNone(route_error(self.event(head, base)))

    def test_main_backmerge_rejects_fork_or_missing_identity(self):
        invalid_identities = [
            {"id": 456, "full_name": "fork/agent-office"},
            {"id": 456, "full_name": "example/agent-office"},
            {"id": 123, "full_name": "fork/agent-office"},
            {"id": True, "full_name": "example/agent-office"},
            {"id": "123", "full_name": "example/agent-office"},
            {"id": 123}, {"full_name": "example/agent-office"},
            {"id": 123, "full_name": "example/agent-office "},
            {}, None,
        ]
        for side in ("head", "base", "event"):
            for identity in invalid_identities:
                with self.subTest(side=side, identity=identity):
                    event = self.event("main", "develop")
                    if side == "event":
                        event["repository"] = identity
                    else:
                        event["pull_request"][side]["repo"] = identity
                    self.assertIsNotNone(route_error(event))

    def test_main_backmerge_accepts_case_insensitive_repository_name(self):
        event = self.event("main", "develop")
        event["pull_request"]["head"]["repo"]["full_name"] = "Example/Agent-Office"
        self.assertIsNone(route_error(event))


class DependencyTest(unittest.TestCase):
    def with_ci(self, files):
        data = {"tools/ci/requirements.txt": REQ, **files}
        return dependency_errors(data, list(data))

    def test_no_application_na(self):
        errors, states = self.with_ci({})
        self.assertEqual(errors, [])
        self.assertEqual(len([s for s in states if "NOT APPLICABLE" in s]), 2)

    def test_missing_lock_and_wrong_hash(self):
        self.assertTrue(self.with_ci({"backend/pyproject.toml": "[project]\nname='demo'\nversion='1.0.0'"})[0])
        self.assertTrue(dependency_errors({"tools/ci/requirements.txt": "demo"}, ["tools/ci/requirements.txt"])[0])

    def test_npm_integrity_registry(self):
        manifest = {"name": "demo", "version": "1.0.0", "dependencies": {"demo-dep": "1.2.3"}}
        dep = {"version": "1.2.3", "resolved": "https://registry.npmjs.org/demo/-/demo-1.2.3.tgz",
               "integrity": "sha512-" + "A" * 86 + "=="}
        lock = {"lockfileVersion": 3, "packages": {"": manifest, "node_modules/demo-dep": dep}}
        def files():
            return {"frontend/package.json": json.dumps(manifest), "frontend/package-lock.json": json.dumps(lock)}
        self.assertEqual(self.with_ci(files())[0], [])
        dep["resolved"] = "https://example.com/demo.tgz"
        self.assertTrue(self.with_ci(files())[0])
        dep["resolved"] = "https://registry.npmjs.org/demo/-/demo-1.2.3.tgz"
        dep.pop("integrity")
        self.assertTrue(self.with_ci(files())[0])

    def test_uv_source_artifact(self):
        spec = "[project]\nname='demo'\nversion='1.0.0'"
        lock = """version = 1
[[package]]
name = "demo"
version = "1.0.0"
source = { virtual = "." }
[[package]]
name = "pkg"
version = "1.2.3"
source = { registry = "https://pypi.org/simple" }
sdist = { url = "https://files.pythonhosted.org/packages/pkg.tar.gz", hash = "sha256:HASH" }
""".replace("HASH", "a" * 64)
        self.assertEqual(self.with_ci({"backend/pyproject.toml": spec, "backend/uv.lock": lock})[0], [])
        self.assertTrue(self.with_ci({"backend/pyproject.toml": spec, "backend/uv.lock": lock.replace("https://pypi.org/simple", "https://example.com/simple")})[0])


class WorkspaceDependencyTest(unittest.TestCase):
    def fixture(self):
        root = {"name": "agent-office-workspace", "version": "0.1.0", "private": True,
                "workspaces": ["frontend", "design-system"]}
        frontend = {"name": "agent-office-frontend", "version": "0.1.0", "private": True,
                    "dependencies": {"react": "19.3.1"}, "devDependencies": {"@agent-office/design-system": "0.1.0"}}
        design = {"name": "@agent-office/design-system", "version": "0.1.0", "private": True,
                  "peerDependencies": {"react": "19.3.1"}}
        packages = {"": root, "frontend": frontend, "design-system": design,
                    "node_modules/agent-office-frontend": {"resolved": "frontend", "link": True},
                    "node_modules/@agent-office/design-system": {"resolved": "design-system", "link": True},
                    "node_modules/react": {"version": "19.3.1", "resolved": "https://registry.npmjs.org/react/-/react-19.3.1.tgz",
                                           "integrity": "sha512-" + "A" * 86 + "=="}}
        return root, frontend, design, {"lockfileVersion": 3, "packages": packages}

    def files(self, root, frontend, design, lock):
        return {name: json.dumps(value) for name, value in {
            "package.json": root, "frontend/package.json": frontend,
            "design-system/package.json": design, "package-lock.json": lock}.items()} | {"tools/ci/requirements.txt": REQ}

    def test_exact_workspace_allowed(self):
        files = self.files(*self.fixture())
        self.assertEqual(architecture_errors(files, list(files)), [])
        self.assertEqual(dependency_errors(files, list(files))[0], [])

    def test_external_or_ambiguous_links_rejected(self):
        for target in ("../backend", "https://example.test/archive", "design-system/../design-system", "frontend"):
            root, frontend, design, lock = self.fixture()
            lock["packages"]["node_modules/@agent-office/design-system"]["resolved"] = target
            files = self.files(root, frontend, design, lock)
            self.assertTrue(dependency_errors(files, list(files))[0])
        root, frontend, design, lock = self.fixture()
        lock["packages"]["node_modules/other"] = {"resolved": "design-system", "link": True}
        files = self.files(root, frontend, design, lock)
        self.assertTrue(dependency_errors(files, list(files))[0])

    def test_root_runtime_and_manifest_mismatch_rejected(self):
        root, frontend, design, lock = self.fixture()
        root["dependencies"] = {"react": "19.3.1"}
        files = self.files(root, frontend, design, lock)
        self.assertTrue(architecture_errors(files, list(files)))
        self.assertTrue(dependency_errors(files, list(files))[0])
        root, frontend, design, lock = self.fixture()
        # Change one child manifest independently of the lock.
        lock["packages"]["design-system"] = dict(design, version="0.2.0")
        files = self.files(root, frontend, design, lock)
        self.assertTrue(dependency_errors(files, list(files))[0])

    def test_workspace_peer_internal_version_and_legacy_lock(self):
        for where, field, value in (
            ("frontend", "devDependencies", {"@agent-office/design-system": "0.2.0"}),
            ("design-system", "peerDependencies", {"react": "20.0.0"}),
            ("design-system", "dependencies", {"unapproved": "1.0.0"}),
        ):
            root, frontend, design, lock = self.fixture()
            child = frontend if where == "frontend" else design
            child[field] = value
            files = self.files(root, frontend, design, lock)
            self.assertTrue(dependency_errors(files, list(files))[0])
        files = self.files(*self.fixture())
        files["frontend/package-lock.json"] = "{}"
        self.assertTrue(architecture_errors(files, list(files)))
        self.assertTrue(dependency_errors(files, list(files))[0])

    def test_osv_covers_both_supported_js_lock_layouts(self):
        from pathlib import Path
        workflow = load_yaml((Path(__file__).resolve().parents[2] / ".github/workflows/guardrails.yml").read_text())
        steps = workflow["jobs"]["dependency-gate"]["steps"]
        run = next(step["run"] for step in steps if step.get("name", "").startswith("Verify OSV Scanner"))
        loop = next(line.strip() for line in run.splitlines() if line.strip().startswith("for lock in "))
        self.assertEqual(set(loop.removeprefix("for lock in ").removesuffix("; do").split()),
                         {"tools/ci/requirements.txt", "backend/uv.lock", "package-lock.json", "frontend/package-lock.json"})

    def test_protected_browser_launchers_use_hoisted_locked_cli(self):
        from pathlib import Path
        root = Path(__file__).resolve().parents[2]
        config = (root / "frontend/e2e-integration/space.config.ts").read_text()
        launcher = (root / "backend/tests/integration/test_postgres.py").read_text()
        self.assertIn("node ../node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4174 --strictPort", config)
        self.assertIn('"../node_modules/@playwright/test/cli.js"', launcher)

    def test_exact_internal_runtime_dependency_and_duplicate_rejected(self):
        root, frontend, design, lock = self.fixture()
        name = "@agent-office/design-system"
        frontend["dependencies"][name] = frontend["devDependencies"].pop(name)
        files = self.files(root, frontend, design, lock)
        self.assertEqual(dependency_errors(files, list(files))[0], [])
        frontend["devDependencies"][name] = design["version"]
        files = self.files(root, frontend, design, lock)
        self.assertTrue(dependency_errors(files, list(files))[0])

    def test_external_registry_integrity_remain_required(self):
        root, frontend, design, lock = self.fixture()
        lock["packages"]["node_modules/react"].pop("integrity")
        files = self.files(root, frontend, design, lock)
        self.assertTrue(dependency_errors(files, list(files))[0])


class ToolingPreflightTest(unittest.TestCase):
    def test_changed_lock_rejected(self):
        import preflight
        from pathlib import Path
        # The actual lock preflight is also executed before pip on every job.
        self.assertFalse(preflight.valid(b"unreviewed dependency changes"))


class ScannerSummaryTest(unittest.TestCase):
    def test_summary_omits_values_paths_and_untrusted_rule(self):
        from scan_summary import summarize
        result = summarize([{"RuleID":"generic-api-key","Secret":"synthetic demo","File":"some private filename","StartLine": 12,"Match":"synthetic matched value"},{"RuleID":"bad\nrule"}])
        self.assertIn("generic-api-key=1", result)
        self.assertIn("(redacted rule)=1", result)
        self.assertNotIn("synthetic", result)
        self.assertNotIn("filename", result)
        self.assertIn(":12", result)


if __name__ == "__main__":
    unittest.main()
