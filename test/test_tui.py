import importlib.util
import json
import sys
import tempfile
import threading
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch


def load_tui_module():
    textual = types.ModuleType("textual")
    textual.work = lambda **_kwargs: (lambda function: function)
    app = types.ModuleType("textual.app")
    app.App = type("App", (), {})
    app.ComposeResult = object
    containers = types.ModuleType("textual.containers")
    containers.Horizontal = type("Horizontal", (), {})
    containers.Vertical = type("Vertical", (), {})
    screen = types.ModuleType("textual.screen")

    class ModalScreen:
        @classmethod
        def __class_getitem__(cls, _item):
            return cls

    screen.ModalScreen = ModalScreen
    widgets = types.ModuleType("textual.widgets")
    for name in ("Button", "Footer", "Header", "Input", "Label", "ListItem", "ListView", "RichLog", "Select", "Static", "TabbedContent", "TabPane", "TextArea"):
        setattr(widgets, name, type(name, (), {}))
    sys.modules.update({
        "textual": textual,
        "textual.app": app,
        "textual.containers": containers,
        "textual.screen": screen,
        "textual.widgets": widgets
    })
    project = Path(__file__).resolve().parents[1]
    spec = importlib.util.spec_from_file_location("TUI", project / "TUI.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules["TUI"] = module
    spec.loader.exec_module(module)
    return module


TUI = load_tui_module()


class TuiCommandTests(unittest.TestCase):
    def test_wrangler_always_uses_npx_and_image_worker_directory(self):
        command, cwd, uses_wrangler = TUI.prepare_command(["wrangler", "deploy"], Path("/tmp/elsewhere"))
        self.assertEqual(command, ["npx", "wrangler", "deploy"])
        self.assertEqual(cwd, TUI.IMAGE_WORKER_DIR)
        self.assertTrue(uses_wrangler)

    def test_wrangler_command_runs_with_explicit_worker_cwd(self):
        process = Mock()
        process.communicate.return_value = ("worker output", "")
        process.returncode = 0
        with patch.object(TUI.subprocess, "Popen", return_value=process) as popen:
            code, output = TUI.run_cmd(["npx", "wrangler", "deploy"], cwd=Path("/tmp/elsewhere"))
        self.assertEqual((code, output), (0, "worker output"))
        args, kwargs = popen.call_args
        self.assertEqual(args[0], ["npx", "wrangler", "deploy"])
        self.assertEqual(kwargs["cwd"], TUI.IMAGE_WORKER_DIR)

    def test_wrangler_missing_directory_and_config_fail_without_fallback(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            missing = Path(temp_dir) / "missing"
            with patch.object(TUI, "IMAGE_WORKER_DIR", missing):
                code, output = TUI.run_cmd(["npx", "wrangler", "dev"])
            self.assertEqual(code, 2)
            self.assertIn("image-worker-Verzeichnis fehlt", output)

            missing_config = Path(temp_dir) / "worker"
            missing_config.mkdir()
            with patch.object(TUI, "IMAGE_WORKER_DIR", missing_config):
                code, output = TUI.run_cmd(["npx", "wrangler", "dev"])
            self.assertEqual(code, 2)
            self.assertIn("Wrangler-Konfiguration fehlt", output)

    def test_wrangler_missing_npx_is_reported(self):
        with patch.object(TUI.subprocess, "Popen", side_effect=FileNotFoundError):
            code, output = TUI.run_cmd(["npx", "wrangler", "dev"])
        self.assertEqual(code, 127)
        self.assertIn("npx", output)

    def test_non_wrangler_commands_default_to_repository_root(self):
        process = Mock()
        process.communicate.return_value = ("", "")
        process.returncode = 0
        with patch.object(TUI.subprocess, "Popen", return_value=process) as popen:
            TUI.run_cmd(["git", "status"])
        self.assertEqual(popen.call_args.kwargs["cwd"], TUI.PROJECT_ROOT)

    def test_long_running_command_can_be_cancelled(self):
        cancel_event = threading.Event()
        timer = threading.Timer(0.1, cancel_event.set)
        timer.start()
        try:
            code, output = TUI.run_cmd([sys.executable, "-c", "import time; time.sleep(10)"], timeout=5, cancel_event=cancel_event)
        finally:
            timer.cancel()
        self.assertEqual(code, 130)
        self.assertIn("abgebrochen", output)

    def test_pull_request_creation_is_argument_safe_and_not_force_push(self):
        command = TUI.build_pr_create_command("develop", "feature/example", "Title", "Body with spaces")
        self.assertEqual(command[:7], ["gh", "pr", "create", "--base", "develop", "--head", "feature/example"])
        self.assertIn("Body with spaces", command)
        self.assertNotIn("--force", command)
        with self.assertRaises(ValueError):
            TUI.build_pr_create_command("main", "main", "Title", "Body")

    def test_pull_request_push_decision_requires_exact_remote_commit_match(self):
        commit = "a" * 40
        self.assertFalse(TUI.remote_branch_needs_push(commit, commit))
        self.assertTrue(TUI.remote_branch_needs_push(commit, None))
        self.assertTrue(TUI.remote_branch_needs_push(commit, "b" * 40))
        with self.assertRaises(ValueError):
            TUI.remote_branch_needs_push("invalid", None)

    def test_pull_request_target_defaults_to_develop_without_falling_back_to_main(self):
        self.assertEqual(TUI.default_pr_target(["main", "develop", "feature"]), "develop")
        self.assertEqual(TUI.default_pr_target(["main", "feature"]), "__select_target__")

    def test_headless_pr_preflight_refuses_dirty_or_unpublished_branches(self):
        with patch.object(TUI, "run_cmd", return_value=(0, " M app.js")) as run_cmd:
            error = TUI.cli_pr_preflight("develop", "feature")
        self.assertIn("Arbeitsbaum", error)
        self.assertEqual(run_cmd.call_count, 1)

        commit = "a" * 40
        results = [(0, ""), (0, commit), (0, commit), (0, "2"), (0, '{"nameWithOwner":"owner/repo"}'), (0, commit), (2, "")]
        with patch.object(TUI, "run_cmd", side_effect=results):
            error = TUI.cli_pr_preflight("develop", "feature")
        self.assertIn("pusht niemals automatisch", error)

    def test_pull_request_overview_formats_all_states_and_checks(self):
        raw = json.dumps([
            {"number": 9, "title": "Review", "headRefName": "feature", "baseRefName": "develop", "author": {"login": "alice"}, "state": "OPEN", "createdAt": "2026-01-02T00:00:00Z", "url": "https://github.com/example/repo/pull/9", "statusCheckRollup": [{"conclusion": "SUCCESS"}]},
            {"number": 8, "title": "Merged", "headRefName": "fix", "baseRefName": "develop", "author": {"login": "bob"}, "state": "CLOSED", "mergedAt": "2026-01-01T00:00:00Z", "createdAt": "2026-01-01T00:00:00Z", "url": "https://github.com/example/repo/pull/8"}
        ])
        output = TUI.build_pull_request_overview(raw, "all")
        self.assertIn("#9 [Open]", output)
        self.assertIn("Checks: bestanden", output)
        self.assertIn("#8 [Merged]", output)

    def test_pull_request_remote_parsing_supports_https_ssh_and_scp(self):
        for remote in (
            "https://github.com/MasterX185/Huette-Dangstetten.git",
            "ssh://git@github.com/MasterX185/Huette-Dangstetten.git",
            "git@github.com:MasterX185/Huette-Dangstetten.git",
        ):
            with self.subTest(remote=remote):
                self.assertEqual(TUI.parse_github_repository(remote), "MasterX185/Huette-Dangstetten")
        with self.assertRaises(ValueError):
            TUI.parse_github_repository("https://example.test/owner/repo.git")

    def test_pull_request_list_is_bound_to_repository_and_state_with_pagination(self):
        command = TUI.pull_request_list_command("MasterX185/Huette-Dangstetten", "merged")
        self.assertIn("--repo", command)
        self.assertIn("MasterX185/Huette-Dangstetten", command)
        self.assertEqual(command[command.index("--state") + 1], "closed")
        self.assertGreaterEqual(int(command[command.index("--limit") + 1]), 100)
        fields = command[-1].split(",")
        self.assertIn("updatedAt", fields)
        self.assertIn("statusCheckRollup", fields)

    def test_pull_request_list_rejects_bad_repository_and_filter(self):
        with self.assertRaises(ValueError):
            TUI.pull_request_list_command("--help", "open")
        with self.assertRaises(ValueError):
            TUI.pull_request_list_command("org/repo", "unexpected")

    def test_github_authentication_status_reports_unavailable_without_exposing_credentials(self):
        with patch.object(TUI, "run_cmd", return_value=(1, "not logged in gho_secret123456")) as run:
            authenticated, message = TUI.github_auth_status()
        self.assertFalse(authenticated)
        self.assertNotIn("gho_secret123456", message)
        self.assertIn("[GitHub-Token verborgen]", message)
        self.assertEqual(run.call_args.args[0], ["gh", "auth", "status", "--hostname", "github.com"])

    def test_pull_request_creation_is_repository_scoped_and_keeps_target(self):
        command = TUI.build_pr_create_command("develop", "fix/offline", "Fix sync", "Description", repository="MasterX185/Huette-Dangstetten")
        self.assertEqual(command[:7], ["gh", "pr", "create", "--base", "develop", "--head", "fix/offline"])
        self.assertEqual(command[command.index("--repo") + 1], "MasterX185/Huette-Dangstetten")
        with self.assertRaises(ValueError):
            TUI.build_pr_create_command("main", "fix/offline", "Fix sync", "Description", repository="--help")

    def test_pull_request_filters_distinguish_open_closed_merged_and_all(self):
        raw = json.dumps([
            {"number": 1, "state": "OPEN", "mergedAt": None},
            {"number": 2, "state": "CLOSED", "mergedAt": None},
            {"number": 3, "state": "CLOSED", "mergedAt": "2026-01-03T00:00:00Z"},
        ])
        self.assertEqual([pr["number"] for pr in TUI.parse_pull_requests(raw, "open")], [1])
        self.assertEqual([pr["number"] for pr in TUI.parse_pull_requests(raw, "closed")], [2])
        self.assertEqual([pr["number"] for pr in TUI.parse_pull_requests(raw, "merged")], [3])
        self.assertEqual(len(TUI.parse_pull_requests(raw, "all")), 3)

    def test_pull_request_details_include_description_and_checks_without_markup_interpretation(self):
        raw = json.dumps({
            "number": 12, "title": "Fix [offline] sync", "body": "Details [without markup]",
            "headRefName": "fix/sync", "baseRefName": "develop", "author": {"login": "alice"},
            "state": "OPEN", "createdAt": "2026-01-01T00:00:00Z", "updatedAt": "2026-01-02T00:00:00Z",
            "url": "https://github.com/example/repo/pull/12", "reviewDecision": "APPROVED",
            "mergeable": "MERGEABLE", "statusCheckRollup": [{"conclusion": "SUCCESS"}],
            "files": [{"path": "offline.js"}]
        })
        details = TUI.build_pull_request_details(raw)
        self.assertIn("Fix [offline] sync", details)
        self.assertIn("Details [without markup]", details)
        self.assertIn("offline.js", details)
        self.assertIn("Checks: bestanden", details)

    def test_pull_request_empty_list_and_api_error_are_not_misreported_as_data(self):
        self.assertEqual(TUI.build_pull_request_overview("[]", "open"), "Keine offenen Pull Requests gefunden.")
        with self.assertRaisesRegex(ValueError, "ungültige PR-Daten"):
            TUI.build_pull_request_overview("API rate limit exceeded", "open")

    def test_pull_request_secret_redaction_never_returns_cli_tokens(self):
        self.assertNotIn("gho_example123456789", TUI.redact_github_secrets("failed gho_example123456789"))
        self.assertNotIn("password", TUI.redact_github_secrets("https://x-access-token:password@github.com/org/repo.git"))

    def test_sql_console_rejects_writes_and_bounds_read_results(self):
        query = TUI.validate_read_only_query("SELECT table_name FROM information_schema.tables;")
        self.assertIn("READ ONLY", query)
        self.assertIn("LIMIT 200", query)
        for unsafe in ("DELETE FROM users", "SELECT * FROM users; DROP TABLE users", "SELECT pg_sleep(20)", "EXPLAIN ANALYZE SELECT 1"):
            with self.subTest(unsafe=unsafe), self.assertRaises(ValueError):
                TUI.validate_read_only_query(unsafe)

    def test_database_url_is_separated_into_environment_fields(self):
        database_url = "postgresql://db-user:secret%21@db.example.test:5432/portal?sslmode=verify-full&options=private"
        env = TUI.build_database_env(database_url)
        self.assertEqual(env["PGHOST"], "db.example.test")
        self.assertEqual(env["PGDATABASE"], "portal")
        self.assertEqual(env["PGPASSWORD"], "secret!")
        self.assertEqual(env["PGSSLMODE"], "verify-full")
        self.assertEqual(TUI.describe_database_connection(database_url), "db.example.test/portal")
        self.assertNotIn("secret", TUI.describe_database_connection(database_url))

    def test_neon_branch_parser_only_exposes_database_branches(self):
        options = TUI.parse_neon_branch_options(json.dumps({
            "branches": [
                {"name": "main", "id": "br-prod", "current": True},
                {"branch_name": "preview/pr-42", "id": "br-preview", "connection_string": "postgres://secret"}
            ]
        }))
        self.assertEqual([(label, value) for label, value, _ in options], [
            ("main · current", "main"), ("preview/pr-42", "preview/pr-42")
        ])
        self.assertNotIn("connection_string", options[1][2])

    def test_debug_apk_build_verification_requires_a_nonempty_artifact(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            apk = Path(temp_dir) / "app-debug.apk"
            self.assertFalse(TUI.verify_debug_apk(apk))
            apk.write_bytes(b"")
            self.assertFalse(TUI.verify_debug_apk(apk))
            apk.write_bytes(b"not-an-apk")
            self.assertFalse(TUI.verify_debug_apk(apk))
            with TUI.zipfile.ZipFile(apk, "w") as archive:
                archive.writestr("AndroidManifest.xml", b"manifest")
            self.assertTrue(TUI.verify_debug_apk(apk))
        self.assertEqual(TUI.CAPACITOR_DEBUG_BUILD_COMMAND, ["npm", "run", "android:debug"])


if __name__ == "__main__":
    unittest.main()