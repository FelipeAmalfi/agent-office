"""BDD acceptance of the offline, explicit project skill verifier."""
import copy
import hashlib
import json
import os
import pathlib
import tempfile
import unittest
from unittest import mock

from tools.devkit.verify_project_skills import CatalogError, validate_catalog
from tools.devkit import bootstrap_skills
from tools.devkit.bootstrap_skills import plan_skill_destination
from tools.devkit.project_skill_layout import ProjectLayoutError, read_project_source

GUARD = "architecture-guardian"
QA = "bdd-tdd-qa"
LOOP = "engineering-loop"
PYTHON = "python-core"
FASTAPI = "fastapi-backend"
TS = "typescript-core"
REACT = "react-vite-frontend"
SKILLS = [
    (GUARD, "core", []),
    (QA, "core", []),
    (LOOP, "core", [GUARD, QA]),
    (PYTHON, "language", [LOOP]),
    (FASTAPI, "framework", [PYTHON]),
    (TS, "language", [LOOP]),
    (REACT, "framework", [TS]),
]
SOURCE_PATHS = {
    GUARD: "core/architecture-guardian",
    QA: "core/bdd-tdd-qa",
    LOOP: "core/engineering-loop",
    PYTHON: "languages/python-core",
    FASTAPI: "backend/fastapi",
    TS: "languages/typescript-core",
    REACT: "web/react-vite",
}
CATALOG = "tools/devkit/project-skills.json"
LOCK = "tools/devkit/skills-lock.json"


class ProjectSkillAcceptance(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="ao-skill-fixture-")
        self.addCleanup(self.temp.cleanup)
        self.root = pathlib.Path(self.temp.name)
        self.catalog = {
            "version": 1,
            "skills": [
                {
                    "id": name,
                    "family": family,
                    "source": "project",
                    "path": f"tools/devkit/skills/{SOURCE_PATHS[name]}/SKILL.md",
                    "requires": requires,
                }
                for name, family, requires in SKILLS
            ],
            "profiles": [
                {
                    "id": "python-fastapi",
                    "stack": ["python", "fastapi"],
                    "root": FASTAPI,
                    "evidence": "backend/pyproject.toml",
                },
                {
                    "id": "typescript-react-vite",
                    "stack": ["typescript", "react", "vite"],
                    "root": REACT,
                    "evidence": "frontend/package.json",
                },
            ],
            "candidates": [
                {"id": "android-kotlin-compose", "family": "mobile", "status": "planned"},
                {"id": "java-spring", "family": "backend", "status": "planned"},
            ],
        }
        self.lock = {
            "version": 1,
            "upstream": [
                {
                    "name": "synthetic-reference",
                    "repository": "example/reference",
                    "commit": "a" * 40,
                    "path": "skills/synthetic-reference",
                    "sha256": {"SKILL.md": "f" * 64},
                }
            ],
            "project": [],
        }
        for name, _, _ in SKILLS:
            data = (
                f"---\nname: {name}\ndescription: Synthetic test skill\n---\n"
                "# Fixture\nNever execute fixture content.\n"
            ).encode()
            self.write(f"tools/devkit/skills/{SOURCE_PATHS[name]}/SKILL.md", data)
            self.lock["project"].append(
                {"name": name, "path": SOURCE_PATHS[name], "sha256": {"SKILL.md": hashlib.sha256(data).hexdigest()}}
            )
        self.write("backend/pyproject.toml",
                   b'[project]\nrequires-python = ">=3.12"\ndependencies = ["fastapi>=0.115"]\n')
        self.write("frontend/package.json", json.dumps({
            "dependencies": {"react": "19.0.0"},
            "devDependencies": {"typescript": "6.0.0", "vite": "8.0.0"},
        }).encode())
        self.sync()

    def write(self, path, data):
        target = self.root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)

    def sync(self):
        self.write(CATALOG, json.dumps(self.catalog).encode())
        self.write(LOCK, json.dumps(self.lock).encode())

    def reject(self, profile="python-fastapi"):
        with self.assertRaisesRegex(CatalogError, "^Invalid project skill catalog$"):
            validate_catalog(self.root, profile)

    def test_v1_explicit_profiles_compose_deterministically_without_network(self):
        # Given the trusted fixture catalog, lock and manifests; when selecting an exact
        # profile, then only its reviewed-source core/language/framework order is returned.
        with mock.patch("urllib.request.urlopen", side_effect=AssertionError("network forbidden")):
            self.assertEqual(validate_catalog(self.root, "python-fastapi"),
                             (GUARD, QA, LOOP, PYTHON, FASTAPI))
            self.assertEqual(validate_catalog(self.root, "typescript-react-vite"),
                             (GUARD, QA, LOOP, TS, REACT))
            self.catalog["skills"].reverse()
            self.sync()
            self.assertEqual(validate_catalog(self.root, "python-fastapi"),
                             (GUARD, QA, LOOP, PYTHON, FASTAPI))

    def test_v2_wrong_version_types_unknown_keys_and_duplicates(self):
        # Given malformed metadata; when verifying; then fail closed with fixed error.
        original = copy.deepcopy(self.catalog)
        mutations = [
            lambda c: c.update(version=True),
            lambda c: c.update(version=2),
            lambda c: c.update(unexpected="not-allowed"),
            lambda c: c.update(skills={}),
            lambda c: c["skills"].append(copy.deepcopy(c["skills"][0])),
            lambda c: c["skills"][0].update(requires="not-list"),
            lambda c: c["skills"][0].update(extra=True),
            lambda c: c["profiles"].append(copy.deepcopy(c["profiles"][0])),
            lambda c: c["candidates"].append(copy.deepcopy(c["candidates"][0])),
        ]
        for mutate in mutations:
            with self.subTest(mutation=mutations.index(mutate)):
                self.catalog = copy.deepcopy(original)
                mutate(self.catalog)
                self.sync()
                self.reject()

    def test_v2_duplicate_json_key_rejected_in_catalog_and_lock(self):
        for path in (CATALOG, LOCK):
            self.sync()
            data = (self.root / path).read_bytes()
            self.write(path, b'{"version":1,' + data[1:])
            self.reject()

    def test_v3_hash_tamper_rejected(self):
        self.write(f"tools/devkit/skills/{SOURCE_PATHS[FASTAPI]}/SKILL.md", b"changed")
        self.reject()

    def test_v3_provenance_downgrade_collision_and_unlocked_skill(self):
        old_catalog, old_lock = copy.deepcopy(self.catalog), copy.deepcopy(self.lock)
        for case in ("third-party", "collision", "unlocked", "bad-pin", "duplicate-lock"):
            with self.subTest(case=case):
                self.catalog, self.lock = copy.deepcopy(old_catalog), copy.deepcopy(old_lock)
                if case == "third-party":
                    self.catalog["skills"][0]["source"] = "upstream"
                elif case == "collision":
                    self.lock["upstream"][0]["name"] = GUARD
                elif case == "unlocked":
                    self.lock["project"].pop()
                elif case == "bad-pin":
                    self.lock["upstream"][0]["commit"] = "main"
                else:
                    self.lock["project"].append(copy.deepcopy(self.lock["project"][0]))
                self.sync()
                self.reject()

    def test_v3_lock_matching_wrong_frontmatter_and_extra_file_rejected(self):
        p = f"tools/devkit/skills/{SOURCE_PATHS[GUARD]}/SKILL.md"
        original = (self.root / p).read_bytes()
        invalid = original.replace(GUARD.encode(), QA.encode(), 1)
        self.write(p, invalid)
        self.lock["project"][0]["sha256"]["SKILL.md"] = hashlib.sha256(invalid).hexdigest()
        self.sync()
        self.reject()
        self.write(p, original)
        self.lock["project"][0]["sha256"]["SKILL.md"] = hashlib.sha256(original).hexdigest()
        self.sync()
        self.write(f"tools/devkit/skills/{SOURCE_PATHS[GUARD]}/unreviewed.py", b"# no executable extras")
        self.reject()

    def test_v4_traversal_absolute_and_unknown_evidence_path_rejected(self):
        original = copy.deepcopy(self.catalog)
        cases = [
            ("skills", 0, "path", "../outside.md"),
            ("skills", 0, "path", "/absolute/SKILL.md"),
            ("skills", 0, "path", f"tools/devkit/skills/{SOURCE_PATHS[QA]}/SKILL.md"),
            ("profiles", 0, "evidence", "frontend/package.json"),
            ("profiles", 0, "evidence", "../unknown.toml"),
        ]
        for section, index, key, value in cases:
            with self.subTest(section=section, key=key):
                self.catalog = copy.deepcopy(original)
                self.catalog[section][index][key] = value
                self.sync()
                self.reject()

    def test_v4_symlink_file_and_ancestor_rejected_without_following(self):
        path = self.root / f"tools/devkit/skills/{SOURCE_PATHS[GUARD]}/SKILL.md"
        moved = self.root / "outside-skill.md"
        path.rename(moved)
        path.symlink_to(moved)
        self.reject()
        path.unlink()
        moved.rename(path)
        directory = path.parent
        outside = self.root / "outside-dir"
        directory.rename(outside)
        directory.symlink_to(outside, target_is_directory=True)
        self.reject()

    def test_v4_symlink_evidence_and_nonregular_entries_rejected(self):
        evidence = self.root / "backend/pyproject.toml"
        moved = self.root / "outside.toml"
        evidence.rename(moved)
        evidence.symlink_to(moved)
        self.reject()
        evidence.unlink()
        moved.rename(evidence)
        skill = self.root / f"tools/devkit/skills/{SOURCE_PATHS[GUARD]}/SKILL.md"
        skill.unlink()
        skill.mkdir()
        self.reject()

    def test_v5_missing_cyclic_duplicate_candidate_and_wrong_stack_dependency(self):
        original = copy.deepcopy(self.catalog)
        cases = [
            (GUARD, ["unknown-skill"]),
            (GUARD, [LOOP]),
            (LOOP, [GUARD, GUARD]),
            (FASTAPI, ["android-kotlin-compose"]),
            (FASTAPI, [TS]),
            (FASTAPI, []),
        ]
        for name, requires in cases:
            with self.subTest(name=name, requires=requires):
                self.catalog = copy.deepcopy(original)
                next(x for x in self.catalog["skills"] if x["id"] == name)["requires"] = requires
                self.sync()
                self.reject()

    def test_v6_unknown_ambiguous_or_candidate_stack_not_selectable(self):
        for selection in ("python", "android-kotlin-compose", "java-spring", "", None):
            with self.subTest(selection=selection):
                self.reject(selection)
        self.catalog["profiles"][1]["stack"] = ["python", "fastapi"]
        self.sync()
        self.reject()

    def test_v6_candidate_cannot_contain_active_path_or_root(self):
        self.catalog["candidates"][0]["path"] = f"tools/devkit/skills/{SOURCE_PATHS[GUARD]}/SKILL.md"
        self.sync()
        self.reject()

    def test_v7_evidence_must_match_explicit_profile_manifest(self):
        self.write("backend/pyproject.toml",
                   b'[project]\nrequires-python = ">=3.12"\ndependencies = ["not-fastapi"]\n')
        self.reject()
        self.write("backend/pyproject.toml",
                   b'[project]\nrequires-python = ">=3.12"\ndependencies = ["fastapi>=0.115"]\n')
        self.write("frontend/package.json", b'{"dependencies":{"react":"19"},"devDependencies":{"typescript":"6"}}')
        self.reject("typescript-react-vite")

    def test_v4_empty_dot_upstream_path_is_not_a_relative_file(self):
        self.lock["upstream"][0]["path"] = "."
        self.sync()
        self.reject()

    def test_v7_python_version_evidence_cannot_be_whitespace(self):
        self.write("backend/pyproject.toml",
                   b'[project]\nrequires-python = "   "\ndependencies = ["fastapi>=0.115"]\n')
        self.reject()

    def test_v2_malformed_nonfinite_and_nested_duplicate_json_rejected(self):
        for payload in (b'{', b'{"version":NaN}', b'{"nested":{"x":1,"x":2}}'):
            self.write(CATALOG, payload)
            self.reject()

    def test_v4_catalog_and_lock_symlink_are_rejected(self):
        for path in (CATALOG, LOCK):
            p = self.root / path
            outside = self.root / "outside.json"
            p.rename(outside)
            p.symlink_to(outside)
            self.reject()
            p.unlink()
            outside.rename(p)


    def test_h2_explicit_lock_paths_disallow_escape_unknown_group_and_alias(self):
        original = copy.deepcopy(self.lock)
        for path in ("../outside", "/absolute", ".", "core/../core/architecture-guardian",
                     "core\\\\architecture-guardian", "unknown/architecture-guardian",
                     SOURCE_PATHS[QA]):
            with self.subTest(path=path):
                self.lock = copy.deepcopy(original)
                self.lock["project"][0]["path"] = path
                self.sync()
                self.reject()

    def test_h2_tree_disallows_empty_unknown_groups_and_unlocked_skills(self):
        base = self.root / "tools/devkit/skills"
        for rel in ("unknown", "core/unlocked", "backend/extra"):
            extra = base / rel
            extra.mkdir(parents=True)
            try:
                self.reject()
            finally:
                extra.rmdir()

    def test_h2_source_group_symlink_and_oversize_rejected(self):
        base = self.root / "tools/devkit/skills"
        group = base / "core"
        outside = self.root / "outside-core"
        group.rename(outside)
        group.symlink_to(outside, target_is_directory=True)
        self.reject()
        group.unlink()
        outside.rename(group)
        data = b"x" * (1024 * 1024 + 1)
        self.write(f"tools/devkit/skills/{SOURCE_PATHS[GUARD]}/SKILL.md", data)
        self.lock["project"][0]["sha256"]["SKILL.md"] = hashlib.sha256(data).hexdigest()
        self.sync()
        self.reject()

    def test_h4_mixed_legacy_neutral_ids_and_duplicate_project_path_rejected(self):
        old = copy.deepcopy(self.lock)
        self.lock["project"][0]["name"] = "esquie-architecture-guardian"
        self.sync()
        self.reject()
        self.lock = copy.deepcopy(old)
        self.lock["project"][1]["path"] = self.lock["project"][0]["path"]
        self.sync()
        self.reject()

    def test_h3_bootstrap_source_and_flat_destination_plan_preserve_existing(self):
        # Only pure source lookup and destination planning, no bootstrap main or apply.
        entry = next(item for item in self.lock["project"] if item["name"] == FASTAPI)
        devkit = self.root / "tools/devkit"
        expected = (devkit / "skills" / SOURCE_PATHS[FASTAPI] / "SKILL.md").read_bytes()
        with mock.patch("urllib.request.urlopen", side_effect=AssertionError("network forbidden")):
            source = read_project_source(devkit, entry, "SKILL.md")
            self.assertEqual(source, expected)
            self.assertEqual(hashlib.sha256(source).hexdigest(), entry["sha256"]["SKILL.md"])
            staged = self.root / "staged" / FASTAPI
            staged.mkdir(parents=True)
            (staged / "SKILL.md").write_bytes(source)
            dest = self.root / "client" / "skills"
            planned = plan_skill_destination(dest, staged)
            self.assertEqual(planned, dest / FASTAPI)
            self.assertFalse(dest.exists())
            # Create only a synthetic existing destination to test the pure plan.
            self.assertIsNotNone(planned)
            planned.mkdir(parents=True)
            (planned / "SKILL.md").write_bytes(source)
            self.assertIsNone(plan_skill_destination(dest, staged))
            (planned / "SKILL.md").write_bytes(b"different fixture")
            with self.assertRaises(ValueError):
                plan_skill_destination(dest, staged)
            self.assertEqual((planned / "SKILL.md").read_bytes(), b"different fixture")

    def test_h3_bootstrap_rejects_malformed_source_and_existing_symlink(self):
        devkit = self.root / "tools/devkit"
        entry = copy.deepcopy(self.lock["project"][0])
        entry["path"] = "../other"
        with self.assertRaises(ProjectLayoutError):
            read_project_source(devkit, entry, "SKILL.md")
        good = self.lock["project"][0]
        with self.assertRaises(ProjectLayoutError):
            read_project_source(devkit, good, "../SKILL.md")
        staged = self.root / "staged" / GUARD
        staged.mkdir(parents=True)
        data = (devkit / "skills" / SOURCE_PATHS[GUARD] / "SKILL.md").read_bytes()
        (staged / "SKILL.md").write_bytes(data)
        dest = self.root / "client" / "skills"
        existing = dest / GUARD
        existing.mkdir(parents=True)
        (existing / "SKILL.md").write_bytes(data)
        (existing / "extra-link").symlink_to(staged / "SKILL.md")
        with self.assertRaises(ValueError):
            plan_skill_destination(dest, staged)

    def test_h3_bootstrap_preflight_reads_only_verified_project_sources(self):
        devkit = self.root / "tools/devkit"
        with mock.patch.object(bootstrap_skills, "BASE", devkit), mock.patch(
            "urllib.request.urlopen", side_effect=AssertionError("network forbidden")
        ):
            loaded = bootstrap_skills.load_lock()
            self.assertEqual(loaded, self.lock)
            data = bootstrap_skills.preflight_project_sources(loaded)
            self.assertEqual(set(data), set(SOURCE_PATHS))
            for entry in self.lock["project"]:
                self.assertEqual(hashlib.sha256(data[entry["name"]]).hexdigest(),
                                 entry["sha256"]["SKILL.md"])
            loaded["upstream"][0]["name"] = GUARD
            with self.assertRaises(ProjectLayoutError):
                bootstrap_skills.preflight_project_sources(loaded)

    def test_h4_bootstrap_lock_duplicate_keys_and_symlink_fail_closed(self):
        devkit = self.root / "tools/devkit"
        path = self.root / LOCK
        old = path.read_bytes()
        with mock.patch.object(bootstrap_skills, "BASE", devkit):
            self.write(LOCK, b'{"version":1,' + old[1:])
            with self.assertRaisesRegex(ProjectLayoutError, "^Invalid project skill lock$"):
                bootstrap_skills.load_lock()
            self.write(LOCK, old)
            moved = self.root / "other-lock.json"
            path.rename(moved)
            path.symlink_to(moved)
            with self.assertRaisesRegex(ProjectLayoutError, "^Invalid project skill lock$"):
                bootstrap_skills.load_lock()

    def test_h4_bootstrap_lock_nonfinite_json_rejected(self):
        devkit = self.root / "tools/devkit"
        # Structurally plausible lock with invalid JSON constant in nested metadata.
        data = json.dumps(self.lock).replace('"f' + 'f' * 63 + '"', 'NaN', 1)
        self.write(LOCK, data.encode())
        with mock.patch.object(bootstrap_skills, "BASE", devkit):
            with self.assertRaisesRegex(ProjectLayoutError, "^Invalid project skill lock$"):
                bootstrap_skills.load_lock()

    def test_h6_apply_refuses_any_legacy_entry_in_either_client_before_acquisition(self):
        # Given an old branded client entry, when an explicit apply is requested,
        # then refuse before network, temporary staging or any client write.
        legacy_names = ("esquie-architecture-guardian", "esquie-bdd-tdd-qa",
                        "esquie-engineering-loop", "esquie-python-core",
                        "esquie-fastapi-backend", "esquie-typescript-core",
                        "esquie-react-vite-frontend")
        for client in (".agents", ".claude"):
            dest = self.root / client / "skills"
            dest.mkdir(parents=True)
            for name in legacy_names:
                for kind in ("directory", "file", "dangling-symlink") + (("fifo",) if hasattr(os, "mkfifo") else ()):
                    with self.subTest(client=client, name=name, kind=kind):
                        entry = dest / name
                        if kind == "directory":
                            entry.mkdir()
                        elif kind == "file":
                            entry.write_bytes(b"legacy fixture")
                        elif kind == "dangling-symlink":
                            entry.symlink_to(self.root / "absent")
                        else:
                            os.mkfifo(entry)
                        try:
                            with mock.patch.object(bootstrap_skills, "ROOT", self.root), mock.patch.object(
                                bootstrap_skills, "BASE", self.root / "tools/devkit"
                            ), mock.patch("sys.argv", ["bootstrap_skills.py", "--apply"]), mock.patch.object(
                                bootstrap_skills, "get_archive", side_effect=AssertionError("acquisition reached")
                            ) as acquire, mock.patch.object(
                                bootstrap_skills.tempfile, "TemporaryDirectory",
                                side_effect=AssertionError("staging reached")
                            ) as stage:
                                with self.assertRaisesRegex(ValueError, "^Legacy client skill requires reviewed migration$"):
                                    bootstrap_skills.main()
                                acquire.assert_not_called()
                                stage.assert_not_called()
                            self.assertEqual(set(dest.iterdir()), {entry})
                        finally:
                            if kind == "directory":
                                entry.rmdir()
                            else:
                                entry.unlink()

    def test_h6_neutral_only_apply_passes_preflight_and_preserves_planned_content(self):
        staged = self.root / "staged" / GUARD
        staged.mkdir(parents=True)
        (staged / "SKILL.md").write_bytes(b"neutral fixture")
        for client in (".agents", ".claude"):
            existing = self.root / client / "skills" / GUARD
            existing.mkdir(parents=True)
            (existing / "SKILL.md").write_bytes(b"neutral fixture")
        bootstrap_skills.preflight_client_destinations(self.root)
        for client in (".agents", ".claude"):
            dest = self.root / client / "skills"
            self.assertIsNone(plan_skill_destination(dest, staged))
            (dest / GUARD / "SKILL.md").write_bytes(b"different fixture")
            with self.assertRaisesRegex(ValueError, "^Existing skill differs; preserved$"):
                plan_skill_destination(dest, staged)
            self.assertEqual((dest / GUARD / "SKILL.md").read_bytes(), b"different fixture")

    def test_h6_verify_does_not_apply_migration_block(self):
        # Verify is not a write operation. Acquisition/staging are mocked; no download.
        entry = self.root / ".claude" / "skills" / "esquie-python-core"
        entry.mkdir(parents=True)
        with mock.patch.object(bootstrap_skills, "ROOT", self.root), mock.patch.object(
            bootstrap_skills, "BASE", self.root / "tools/devkit"
        ), mock.patch("sys.argv", ["bootstrap_skills.py", "--verify"]), mock.patch.object(
            bootstrap_skills.tempfile, "TemporaryDirectory",
            side_effect=RuntimeError("verify reached staging")
        ) as stage, mock.patch.object(bootstrap_skills, "get_archive") as acquire:
            with self.assertRaisesRegex(RuntimeError, "^verify reached staging$"):
                bootstrap_skills.main()
            stage.assert_called_once()
            acquire.assert_not_called()
        self.assertTrue(entry.is_dir())

if __name__ == "__main__":
    unittest.main()
