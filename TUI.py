#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import os
import re
import shlex
import signal
import shutil
import subprocess
import sys
import threading
import tempfile
import time
import zipfile
from urllib.parse import parse_qs, unquote, urlparse
from pathlib import Path

try:
    from textual import work
    from textual.app import App, ComposeResult
    from textual.containers import Horizontal, Vertical
    from textual.screen import ModalScreen
    from textual.widgets import (
        Button,
        Footer,
        Header,
        Input,
        Label,
        ListItem,
        ListView,
        RichLog,
        Select,
        Static,
        TabbedContent,
        TabPane,
        TextArea,
    )
except ModuleNotFoundError as error:
    if error.name and error.name.split(".", 1)[0] == "textual":
        if __name__ == "__main__":
            print("Textual ist nicht installiert. Installiere die TUI-Abhängigkeiten mit: python3 -m pip install --user -r requirements-tui.txt", file=sys.stderr)
            raise SystemExit(2)
    raise

PROJECT_ROOT = Path(__file__).resolve().parent
IMAGE_WORKER_DIR = PROJECT_ROOT / "image-worker"
CAPACITOR_DEBUG_BUILD_COMMAND = ["npm", "run", "android:debug"]
DEBUG_APK_RELATIVE_PATH = Path("android/app/build/outputs/apk/debug/app-debug.apk")


def detect_neon_cli() -> str | None:
    for bin_name in ("neon", "neonctl"):
        if shutil.which(bin_name):
            return bin_name
    return None


def prepare_command(cmd: list[str], cwd: Path | None = None) -> tuple[list[str], Path, bool]:
    normalized = list(cmd)
    if normalized and normalized[0] == "wrangler":
        normalized = ["npx", "wrangler", *normalized[1:]]
    uses_wrangler = normalized and normalized[0] == "npx" and "wrangler" in normalized[1:3]
    return normalized, IMAGE_WORKER_DIR if uses_wrangler else (cwd or PROJECT_ROOT), bool(uses_wrangler)


def wrangler_cmd(sub_args: list[str]) -> list[str]:
    return ["npx", "wrangler", *sub_args]


def build_pr_create_command(base: str, head: str, title: str, body: str, draft: bool = False, repository: str | None = None) -> list[str]:
    base = base.strip()
    head = head.strip()
    if not base or not head or base == head:
        raise ValueError("Bitte unterschiedliche Base- und Head-Branches auswählen.")
    if not title.strip():
        raise ValueError("Bitte einen PR-Titel eingeben.")
    cmd = ["gh", "pr", "create", "--base", base, "--head", head, "--title", title.strip(), "--body", body]
    if repository:
        if not re.fullmatch(r"[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}", repository):
            raise ValueError("Ungültiges GitHub-Repository.")
        cmd.extend(["--repo", repository])
    if draft:
        cmd.append("--draft")
    return cmd


def remote_branch_needs_push(local_commit: str, remote_commit: str | None) -> bool:
    if not re.fullmatch(r"[0-9a-f]{40,64}", local_commit.strip(), re.IGNORECASE):
        raise ValueError("Lokaler Branch-Commit konnte nicht sicher bestimmt werden.")
    if remote_commit is None:
        return True
    if not re.fullmatch(r"[0-9a-f]{40,64}", remote_commit.strip(), re.IGNORECASE):
        raise ValueError("Remote-Branch-Commit konnte nicht sicher bestimmt werden.")
    return local_commit.strip().lower() != remote_commit.strip().lower()


def default_pr_target(branches: list[str]) -> str:
    return "develop" if "develop" in branches else "__select_target__"


def neon_profile_status_cmd() -> list[str]:
    cli = detect_neon_cli() or "neon"
    return [cli, "profile", "list", "-o", "json"] if cli == "neon" else [cli, "me"]


def parse_neon_branch_options(raw_output: str) -> list[tuple[str, str, dict]]:
    try:
        value = json.loads(raw_output)
    except json.JSONDecodeError as error:
        raise ValueError("Neon-CLI hat keine JSON-Branchdaten geliefert.") from error
    branches = value.get("branches", value.get("data", [])) if isinstance(value, dict) else value
    if isinstance(branches, dict):
        branches = branches.get("branches", [])
    if not isinstance(branches, list):
        raise ValueError("Neon-CLI hat eine unerwartete Branchstruktur geliefert.")
    options = []
    seen = set()
    for branch in branches:
        if isinstance(branch, str):
            name, details = branch.strip(), {}
        elif isinstance(branch, dict):
            safe_fields = {
                "id", "name", "branch_name", "branchName", "parent_id", "parentId", "current",
                "is_default", "primary", "created_at", "updated_at", "state", "status", "compute_status", "region"
            }
            details = {
                key: (value[:120] if isinstance(value, str) else value)
                for key, value in branch.items()
                if key in safe_fields and (isinstance(value, (str, bool, int)) or value is None)
            }
            name = str(branch.get("name") or branch.get("branch_name") or branch.get("branchName") or branch.get("branch") or branch.get("id") or "").strip()
        else:
            continue
        if not name or name in seen:
            continue
        seen.add(name)
        state = " · current" if details.get("current") or details.get("is_default") or details.get("primary") else ""
        options.append((f"{name}{state}", name, details))
    return options


def verify_debug_apk(path: Path) -> bool:
    try:
        return path.is_file() and path.stat().st_size > 0 and zipfile.is_zipfile(path)
    except OSError:
        return False


def redact_github_secrets(value: str) -> str:
    text = re.sub(r"\b(?:gh[pousr]_[A-Za-z0-9_]{5,}|github_pat_[A-Za-z0-9_]{5,})\b", "[GitHub-Token verborgen]", str(value))
    return re.sub(r"(https?://)[^/@\s]+@", r"\1[Zugangsdaten verborgen]@", text, flags=re.IGNORECASE)


def parse_github_repository(remote_url: str) -> str:
    value = str(remote_url or "").strip()
    scp_match = re.fullmatch(r"(?:[^@]+@)?github\.com:([^/]+)/([^/]+?)(?:\.git)?/?", value, re.IGNORECASE)
    if scp_match:
        owner, repository = scp_match.groups()
    else:
        try:
            parsed = urlparse(value)
        except ValueError as error:
            raise ValueError("GitHub-Remote-URL ist ungültig.") from error
        if parsed.scheme not in {"https", "ssh", "git"} or (parsed.hostname or "").lower() != "github.com":
            raise ValueError("Der origin-Remote verweist nicht auf github.com.")
        segments = [segment for segment in parsed.path.strip("/").split("/") if segment]
        if len(segments) != 2:
            raise ValueError("GitHub-Remote muss Owner und Repository enthalten.")
        owner, repository = segments
        repository = re.sub(r"\.git$", "", repository, flags=re.IGNORECASE)
    if not re.fullmatch(r"[A-Za-z0-9_.-]{1,100}", owner) or not re.fullmatch(r"[A-Za-z0-9_.-]{1,100}", repository):
        raise ValueError("GitHub-Remote enthält einen ungültigen Owner oder Repository-Namen.")
    return f"{owner}/{repository}"


def discover_github_repository() -> str:
    code, remote = run_cmd(["git", "remote", "get-url", "origin"], timeout=8)
    if code == 0 and remote:
        return parse_github_repository(remote.splitlines()[0])
    code, output = run_cmd(["gh", "repo", "view", "--json", "nameWithOwner"], timeout=20)
    if code != 0:
        raise RuntimeError(output or "GitHub-Repository konnte weder aus origin noch mit gh ermittelt werden.")
    try:
        repository = json.loads(output).get("nameWithOwner", "")
        if not re.fullmatch(r"[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}", repository):
            raise ValueError
        return repository
    except (AttributeError, json.JSONDecodeError, TypeError, ValueError) as error:
        raise RuntimeError("GitHub CLI lieferte keinen gültigen Repository-Namen.") from error


def github_auth_status() -> tuple[bool, str]:
    code, output = run_cmd(["gh", "auth", "status", "--hostname", "github.com"], timeout=20)
    return code == 0, redact_github_secrets(output)


def parse_pull_requests(raw_json: str, state: str = "open") -> list[dict]:
    try:
        pull_requests = json.loads(raw_json)
    except json.JSONDecodeError as error:
        raise ValueError(f"GitHub lieferte ungültige PR-Daten: {error}") from error
    if not isinstance(pull_requests, list):
        raise ValueError("GitHub lieferte keine Pull-Request-Liste.")
    if state not in {"open", "closed", "merged", "all"}:
        raise ValueError("Ungültiger Pull-Request-Filter.")
    parsed = [pr for pr in pull_requests if isinstance(pr, dict)]
    if state == "open":
        return [pr for pr in parsed if str(pr.get("state", "")).lower() == "open"]
    if state == "merged":
        return [pr for pr in parsed if pr.get("mergedAt")]
    if state == "closed":
        return [pr for pr in parsed if str(pr.get("state", "")).lower() == "closed" and not pr.get("mergedAt")]
    return parsed


def summarize_pull_request(pr: dict) -> str:
    state = "Merged" if pr.get("mergedAt") else str(pr.get("state", "unknown")).title()
    if pr.get("isDraft"):
        state += " · Draft"
    checks = pr.get("statusCheckRollup") or []
    check_states = {str(check.get("conclusion") or check.get("state") or "").upper() for check in checks if isinstance(check, dict)}
    check_summary = "Checks: keine"
    if "FAILURE" in check_states or "ERROR" in check_states or "ACTION_REQUIRED" in check_states:
        check_summary = "Checks: fehlgeschlagen"
    elif check_states and check_states <= {"SUCCESS", "NEUTRAL", "SKIPPED"}:
        check_summary = "Checks: bestanden"
    elif check_states:
        check_summary = "Checks: laufen"
    author = pr.get("author") if isinstance(pr.get("author"), dict) else {}
    review_decision = str(pr.get("reviewDecision") or "Review: unbekannt").replace("REVIEW_REQUIRED", "Review erforderlich").replace("APPROVED", "Review genehmigt").replace("CHANGES_REQUESTED", "Änderungen angefordert")
    mergeable = str(pr.get("mergeable") or "unknown").replace("MERGEABLE", "mergefähig").replace("CONFLICTING", "Konflikte").replace("UNKNOWN", "Merge-Status unbekannt")
    created = str(pr.get("createdAt", ""))[:10] or "unbekannt"
    updated = str(pr.get("updatedAt", ""))[:10] or "unbekannt"
    return (
        f"#{pr.get('number', '?')} [{state}] {pr.get('title', '(ohne Titel)')}\n"
        f"  {pr.get('headRefName', '?')} → {pr.get('baseRefName', '?')} · {author.get('login', '?')} · "
        f"erstellt {created} · aktualisiert {updated} · {check_summary} · {review_decision} · {mergeable}\n"
        f"  {pr.get('url', '')}"
    )


def build_pull_request_overview(raw_json: str, state: str = "open") -> str:
    pull_requests = parse_pull_requests(raw_json, state)
    if not pull_requests:
        return {"open": "Keine offenen Pull Requests gefunden.", "closed": "Keine geschlossenen Pull Requests gefunden.",
                "merged": "Keine gemergten Pull Requests gefunden.", "all": "Keine Pull Requests gefunden."}[state]
    return "\n\n".join(summarize_pull_request(pr) for pr in pull_requests)


def build_pull_request_details(raw_json: str) -> str:
    try:
        pr = json.loads(raw_json)
    except json.JSONDecodeError as error:
        raise ValueError(f"GitHub lieferte ungültige PR-Details: {error}") from error
    if not isinstance(pr, dict):
        raise ValueError("GitHub lieferte keine PR-Details.")
    summary = summarize_pull_request(pr)
    files = pr.get("files") or []
    file_names = [str(file.get("path", "")) for file in files if isinstance(file, dict) and file.get("path")]
    body = str(pr.get("body") or "(Keine Beschreibung)").strip()
    return f"{summary}\n\nBeschreibung:\n{body}\n\nGeänderte Dateien ({len(file_names)}):\n" + ("\n".join(file_names) or "(keine Dateiliste verfügbar)")

def pull_request_list_command(repository: str | None = None, state: str = "open", limit: int = 1000) -> list[str]:
    if state not in {"open", "closed", "merged", "all"}:
        raise ValueError("Ungültiger Pull-Request-Filter.")
    if not isinstance(limit, int) or not 1 <= limit <= 1000:
        raise ValueError("Die Pull-Request-Anzahl muss zwischen 1 und 1000 liegen.")
    target_repository = repository or discover_github_repository()
    if not re.fullmatch(r"[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}", target_repository):
        raise ValueError("Ungültiges GitHub-Repository.")
    api_state = "closed" if state == "merged" else state
    return [
        "gh", "pr", "list", "--repo", target_repository, "--state", api_state, "--limit", str(limit), "--json",
        "number,title,body,headRefName,baseRefName,author,state,createdAt,updatedAt,url,isDraft,reviewDecision,mergedAt,statusCheckRollup,mergeable"
    ]


def pull_request_details_command(repository: str, number: int) -> list[str]:
    if not re.fullmatch(r"[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}", repository or ""):
        raise ValueError("Ungültiges GitHub-Repository.")
    if not isinstance(number, int) or number < 1:
        raise ValueError("Ungültige Pull-Request-Nummer.")
    return ["gh", "pr", "view", str(number), "--repo", repository, "--json",
            "number,title,body,headRefName,baseRefName,author,state,createdAt,updatedAt,url,isDraft,reviewDecision,mergedAt,statusCheckRollup,mergeable,files"]


def build_database_env(database_url: str | None = None) -> dict[str, str]:
    value = database_url or os.environ.get("DATABASE_URL", "")
    parsed = urlparse(value)
    if parsed.scheme not in {"postgres", "postgresql"} or not parsed.hostname or not parsed.path.strip("/"):
        raise ValueError("Für die SQL-Konsole muss eine gültige DATABASE_URL in der TUI-Umgebung gesetzt sein.")
    env = {
        "PGHOST": parsed.hostname,
        "PGPORT": str(parsed.port or 5432),
        "PGDATABASE": unquote(parsed.path.lstrip("/")),
        "PGSSLMODE": "require",
        "PGCONNECT_TIMEOUT": "8",
        "PGAPPNAME": "huettenportal-tui-readonly"
    }
    if parsed.username:
        env["PGUSER"] = unquote(parsed.username)
    if parsed.password:
        env["PGPASSWORD"] = unquote(parsed.password)
    options = parse_qs(parsed.query)
    if options.get("sslmode", [""])[0] in {"verify-ca", "verify-full"}:
        env["PGSSLMODE"] = options["sslmode"][0]
    return env


def describe_database_connection(database_url: str | None = None) -> str:
    value = database_url or os.environ.get("DATABASE_URL", "")
    try:
        parsed = urlparse(value)
        if parsed.scheme not in {"postgres", "postgresql"} or not parsed.hostname:
            return "nicht konfiguriert"
        database = unquote(parsed.path.lstrip("/")) or "(Datenbank unbekannt)"
        return f"{parsed.hostname}/{database}"
    except ValueError:
        return "ungültige URL (Wert verborgen)"


def validate_read_only_query(query: str) -> str:
    value = query.strip()
    if value.endswith(";"):
        value = value[:-1].rstrip()
    if not value or len(value) > 20_000 or ";" in value or "--" in value or "/*" in value or "*/" in value or "\\" in value:
        raise ValueError("Die Abfrage ist leer, zu lang oder enthält unzulässige SQL-Steuerzeichen.")
    if not re.match(r"^(SELECT|SHOW|EXPLAIN)\b", value, re.IGNORECASE):
        raise ValueError("Die Neon-Konsole erlaubt ausschließlich SELECT, SHOW und EXPLAIN-Abfragen.")
    if re.search(r"\bEXPLAIN\s+(?:\([^)]*\bANALYZE\b|ANALYZE\b)|\bINTO\s+(?:TEMP|TEMPORARY|UNLOGGED|TABLE)\b", value, re.IGNORECASE):
        raise ValueError("EXPLAIN ANALYZE und SELECT INTO sind in der schreibgeschützten Konsole nicht erlaubt.")
    if re.search(r"\b(?:pg_[A-Za-z0-9_]+|set_config|nextval|setval|lo_[A-Za-z0-9_]+|dblink[A-Za-z0-9_]*)\s*\(", value, re.IGNORECASE):
        raise ValueError("Diese Abfrage enthält eine nicht erlaubte Funktion.")
    if value.upper().startswith("SELECT"):
        value = f"SELECT * FROM ({value}) AS portal_readonly_result LIMIT 200"
    return f"BEGIN TRANSACTION READ ONLY; SET LOCAL statement_timeout = '10s'; {value}; COMMIT;"


NEON_INSPECTION_QUERIES = {
    "Verbindung": "SELECT current_database() AS database, current_schema() AS schema, inet_server_addr() AS server, current_setting('server_version') AS version",
    "Datenbanken": "SELECT datname FROM pg_database WHERE datistemplate = false ORDER BY datname",
    "Schemas": "SELECT schema_name FROM information_schema.schemata WHERE schema_name NOT IN ('pg_catalog', 'information_schema') ORDER BY schema_name",
    "Tabellen": "SELECT table_schema, table_name FROM information_schema.tables WHERE table_type = 'BASE TABLE' AND table_schema NOT IN ('pg_catalog', 'information_schema') ORDER BY table_schema, table_name",
    "Spalten": "SELECT table_schema, table_name, column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema NOT IN ('pg_catalog', 'information_schema') ORDER BY table_schema, table_name, ordinal_position",
    "Indizes": "SELECT schemaname, tablename, indexname, indexdef FROM pg_indexes WHERE schemaname NOT IN ('pg_catalog', 'information_schema') ORDER BY schemaname, tablename, indexname",
    "Migrations-Tabellen": "SELECT table_schema, table_name FROM information_schema.tables WHERE table_name ILIKE '%migration%' ORDER BY table_schema, table_name"
}


def run_cmd(
    cmd: list[str],
    timeout: int = 25,
    cwd: Path | None = None,
    env: dict[str, str] | None = None,
    input_text: str | None = None,
    cancel_event: threading.Event | None = None,
) -> tuple[int, str]:
    cmd, command_cwd, uses_wrangler = prepare_command(cmd, cwd)
    if uses_wrangler and not IMAGE_WORKER_DIR.is_dir():
        return 2, f"image-worker-Verzeichnis fehlt: {IMAGE_WORKER_DIR}"
    if uses_wrangler and not (IMAGE_WORKER_DIR / "wrangler.toml").is_file():
        return 2, f"Wrangler-Konfiguration fehlt: {IMAGE_WORKER_DIR / 'wrangler.toml'}"
    try:
        command_env = os.environ.copy()
        if env:
            command_env.update(env)
        process = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            stdin=subprocess.PIPE if input_text is not None else subprocess.DEVNULL,
            text=True,
            cwd=command_cwd,
            env=command_env,
            start_new_session=(os.name == "posix")
        )
        deadline = time.monotonic() + timeout
        first_communicate = True
        while True:
            try:
                stdout, stderr = process.communicate(
                    input=input_text if first_communicate else None,
                    timeout=min(0.25, max(0.01, deadline - time.monotonic()))
                )
                out = redact_github_secrets("\n".join(part for part in (stdout.strip(), stderr.strip()) if part))
                return process.returncode, out
            except subprocess.TimeoutExpired:
                first_communicate = False
                cancelled = bool(cancel_event and cancel_event.is_set())
                expired = time.monotonic() >= deadline
                if not cancelled and not expired:
                    continue
                try:
                    if os.name == "posix":
                        os.killpg(process.pid, signal.SIGTERM)
                    else:
                        process.terminate()
                    stdout, stderr = process.communicate(timeout=2)
                except (ProcessLookupError, subprocess.TimeoutExpired):
                    if process.poll() is None:
                        if os.name == "posix":
                            try:
                                os.killpg(process.pid, signal.SIGKILL)
                            except ProcessLookupError:
                                pass
                        else:
                            process.kill()
                    stdout, stderr = process.communicate()
                out = redact_github_secrets("\n".join(part for part in (stdout.strip(), stderr.strip()) if part))
                message = "Befehl abgebrochen." if cancelled else f"Timeout nach {timeout}s."
                return (130 if cancelled else 124), "\n".join(part for part in (message, out) if part)
    except FileNotFoundError:
        return 127, f"Befehl '{cmd[0]}' nicht gefunden."


def discover_branches() -> list[str]:
    code, out = run_cmd(["git", "for-each-ref", "--format=%(refname:short)", "refs/heads/"], timeout=5)
    if code != 0 or not out:
        return ["main", "develop"]
    branches = [line.strip() for line in out.splitlines() if line.strip()]
    return branches or ["main", "develop"]


def discover_workflows() -> list[str]:
    wf_dir = PROJECT_ROOT / ".github/workflows"
    if not wf_dir.exists():
        return []
    return sorted(
        p.name for p in wf_dir.iterdir()
        if p.is_file() and p.suffix in {".yml", ".yaml"}
    )


def discover_tags() -> list[str]:
    code, out = run_cmd(["git", "tag", "--sort=-creatordate"], timeout=5)
    if code != 0 or not out:
        return []
    return [line.strip() for line in out.splitlines() if line.strip()]


def discover_wrangler_envs() -> list[str]:
    envs = ["default", "staging", "production"]
    toml_path = IMAGE_WORKER_DIR / "wrangler.toml"
    if toml_path.exists():
        txt = toml_path.read_text(encoding="utf-8", errors="ignore")
        envs.extend(re.findall(r"^\s*\[env\.([A-Za-z0-9_-]+)\]", txt, re.MULTILINE))
    for name in ("wrangler.json", "wrangler.jsonc"):
        p = IMAGE_WORKER_DIR / name
        if p.exists():
            try:
                data = json.loads(p.read_text(encoding="utf-8", errors="ignore"))
                if isinstance(data.get("env"), dict):
                    envs.extend(str(k) for k in data["env"].keys())
            except json.JSONDecodeError:
                pass
    return list(dict.fromkeys(envs))


def build_auto_pr_content(base: str, head: str) -> tuple[str, str]:
    range_ref = f"{base}..{head}"
    _, log_out = run_cmd(["git", "log", "--no-merges", "--pretty=format:%s", range_ref], timeout=8)
    _, stat_out = run_cmd(["git", "diff", "--stat", f"{base}...{head}"], timeout=8)

    commits = [c.strip() for c in log_out.splitlines() if c.strip()]
    title = commits[0] if commits else f"{head} -> {base}"

    groups: dict[str, list[str]] = {"Features": [], "Fixes": [], "Sonstiges": []}
    for c in commits:
        if re.match(r"^feat(\(.+\))?:", c):
            groups["Features"].append(c)
        elif re.match(r"^fix(\(.+\))?:", c):
            groups["Fixes"].append(c)
        else:
            groups["Sonstiges"].append(c)

    lines = ["## Zusammenfassung", ""]
    for label, items in groups.items():
        if items:
            lines.append(f"### {label}")
            lines.extend(f"- {item}" for item in items)
            lines.append("")

    if stat_out:
        lines.extend(["### Geänderte Dateien", "```text", stat_out, "```", ""])

    lines.extend(["### Checkliste", "- [ ] Tests / Checks grün", "- [ ] Doku / Config geprüft"])
    return title, "\n".join(lines).strip()


def build_local_release_notes(tag: str, prev_tag: str | None) -> str:
    ref = f"{prev_tag}..HEAD" if prev_tag else "HEAD"
    _, log_out = run_cmd(["git", "log", "--no-merges", "--pretty=format:* %s (%h)", ref], timeout=8)
    header = f"# Release {tag}" + (f" (seit {prev_tag})" if prev_tag else "")
    return f"{header}\n\n{log_out or '* Keine neuen Commits gefunden.'}"


def neon_cmd(sub_args: list[str], project_id: str | None = None) -> list[str]:
    cli = detect_neon_cli() or "neon"
    cmd = [cli] + sub_args
    pid = (project_id or os.environ.get("NEON_PROJECT_ID", "")).strip()
    if pid and "--project-id" not in cmd:
        cmd.extend(["--project-id", pid])
    return cmd

def _select_value(self, selector: str, fallback: str = "") -> str:
    value = self.query_one(selector, Select).value
    if value is Select.BLANK or value is None:
        return fallback
    return str(value).strip()

# --- Externe / Headless-Aktionen ---

def _print_and_return(cmd: list[str], timeout: int = 30) -> int:
    prepared, command_cwd, uses_wrangler = prepare_command(cmd)
    print(f"$ {' '.join(shlex.quote(part) for part in prepared)}")
    if uses_wrangler:
        print(f"(cwd: {command_cwd})")
    code, out = run_cmd(prepared, timeout=timeout, cwd=command_cwd)
    if out:
        print(out)
    return code


def cli_git_status() -> int:
    return _print_and_return(["git", "status"], timeout=15)


def cli_git_commit(message: str) -> int:
    code_add, out_add = run_cmd(["git", "add", "-A"], timeout=20)
    if out_add:
        print(out_add)
    if code_add != 0:
        return code_add
    return _print_and_return(["git", "commit", "-m", message], timeout=20)


def cli_git_push(branch: str | None = None) -> int:
    cmd = ["git", "push"] + (["origin", branch] if branch else [])
    return _print_and_return(cmd, timeout=45)


def cli_git_pull(branch: str | None = None) -> int:
    cmd = ["git", "pull"] + (["origin", branch] if branch else [])
    return _print_and_return(cmd, timeout=45)


def cli_pr_preflight(base: str, head: str) -> str:
    if not base.strip() or not head.strip() or base.strip() == head.strip():
        return "Base- und Head-Branch müssen verschieden sein."
    code, output = run_cmd(["git", "status", "--porcelain"], timeout=10)
    if code != 0 or output:
        return "Der Arbeitsbaum ist nicht sauber oder sein Status konnte nicht gelesen werden; PR-Erstellung abgebrochen."
    for branch in (base, head):
        code, output = run_cmd(["git", "rev-parse", "--verify", f"{branch}^{{commit}}"], timeout=10)
        if code != 0:
            return f"Branch „{branch}“ ist lokal nicht verfügbar: {output}"
    code, output = run_cmd(["git", "rev-list", "--count", f"{base}..{head}"], timeout=10)
    if code != 0 or not output.strip().isdigit() or int(output.strip()) < 1:
        return "Der Head-Branch enthält keine überprüfbaren Commits gegenüber dem Base-Branch."
    code, output = run_cmd(["gh", "repo", "view", "--json", "nameWithOwner"], timeout=20)
    if code != 0:
        return f"GitHub-Repository oder Anmeldung nicht verfügbar: {output}"
    local_code, local_hash = run_cmd(["git", "rev-parse", "--verify", f"{head}^{{commit}}"], timeout=10)
    if local_code != 0:
        return f"Lokaler Head-Commit konnte nicht gelesen werden: {local_hash}"
    remote_code, remote = run_cmd(["git", "ls-remote", "--exit-code", "origin", f"refs/heads/{head}"], timeout=25)
    if remote_code == 2:
        return "Der Head-Branch fehlt auf origin. Dieser Headless-Aufruf pusht niemals automatisch; pushe explizit oder erstelle den PR im TUI nach Bestätigung."
    if remote_code != 0:
        return f"Remote-Branch konnte nicht geprüft werden: {remote}"
    remote_hash = remote.split()[0] if remote.split() else ""
    if not re.fullmatch(r"[0-9a-f]{40,64}", remote_hash, re.IGNORECASE) or local_hash.strip().lower() != remote_hash.lower():
        return "Der Remote-Branch ist nicht exakt auf dem lokalen Commit. Pushe explizit oder verwende die bestätigte Push-Aktion im TUI."
    return ""


def cli_create_pr(base: str, head: str, title: str | None = None, draft: bool = False) -> int:
    preflight_error = cli_pr_preflight(base, head)
    if preflight_error:
        print(preflight_error)
        return 2
    auto_title, body = build_auto_pr_content(base, head)
    final_title = title or auto_title
    return _print_and_return(build_pr_create_command(base, head, final_title, body, draft), timeout=30)


def cli_pr_ready(head: str | None = None) -> int:
    return _print_and_return(["gh", "pr", "ready"] + ([head] if head else []), timeout=20)


def cli_pr_checks() -> int:
    return _print_and_return(["gh", "pr", "checks"], timeout=30)


def cli_pr_merge(head: str | None = None) -> int:
    return _print_and_return(["gh", "pr", "merge"] + ([head] if head else []) + ["--merge"], timeout=30)


def cli_run_workflow(workflow: str, ref: str | None = None, opts: list[str] | None = None) -> int:
    cmd = ["gh", "workflow", "run", workflow]
    if ref:
        cmd.extend(["--ref", ref])
    if opts:
        cmd.extend(opts)
    return _print_and_return(cmd, timeout=30)


def cli_list_runs(limit: int = 10) -> int:
    return _print_and_return(["gh", "run", "list", "--limit", str(limit)], timeout=20)


def cli_watch_run(timeout: int = 120) -> int:
    return _print_and_return(["gh", "run", "watch"], timeout=timeout)


def cli_release_notes(tag: str, prev_tag: str | None = None) -> int:
    print(build_local_release_notes(tag, prev_tag))
    return 0


def cli_create_release(tag: str, prev_tag: str | None = None, asset: str | None = None) -> int:
    notes = build_local_release_notes(tag, prev_tag)
    with tempfile.NamedTemporaryFile("w", suffix=".md", delete=False, encoding="utf-8") as tmp:
        tmp.write(notes)
        notes_path = tmp.name
    try:
        cmd = ["gh", "release", "create", tag, "--title", tag, "--notes-file", notes_path]
        if asset:
            cmd.append(asset)
        return _print_and_return(cmd, timeout=45)
    finally:
        Path(notes_path).unlink(missing_ok=True)


def cli_wrangler_dev(env: str | None = None, timeout: int = 30) -> int:
    cmd = wrangler_cmd(["dev"] + (["--env", env] if env and env != "default" else []))
    return _print_and_return(cmd, timeout=timeout)


def cli_wrangler_deploy(env: str | None = None) -> int:
    cmd = wrangler_cmd(["deploy"] + (["--env", env] if env and env != "default" else []))
    return _print_and_return(cmd, timeout=60)


def cli_wrangler_tail(env: str | None = None, timeout: int = 30) -> int:
    cmd = wrangler_cmd(["tail"] + (["--env", env] if env and env != "default" else []))
    return _print_and_return(cmd, timeout=timeout)


def cli_neon_branches(project_id: str | None = None) -> int:
    return _print_and_return(neon_cmd(["branches", "list"], project_id=project_id), timeout=20)


def cli_neon_create_branch(name: str, parent: str = "main", project_id: str | None = None) -> int:
    args = ["branches", "create", "--parent", parent] + (["--name", name] if name else [])
    return _print_and_return(neon_cmd(args, project_id=project_id), timeout=25)


def cli_neon_conn(branch: str, pooled: bool = False, no_secrets: bool = True, project_id: str | None = None) -> int:
    args = ["connection-string", branch]
    if pooled:
        args.append("--pooled")
    if no_secrets and detect_neon_cli() == "neon":
        args.append("--no-secrets")
    return _print_and_return(neon_cmd(args, project_id=project_id), timeout=20)


def cli_copilot(prompt: str, timeout: int = 120) -> int:
    return _print_and_return(["copilot", "-p", prompt], timeout=timeout)


def cli_junie(prompt: str, timeout: int = 120) -> int:
    junie_cmd = os.environ.get("JUNIE_CMD", "").strip()
    if not junie_cmd:
        print("JUNIE_CMD ist nicht gesetzt (z. B. export JUNIE_CMD='junie run').")
        return 1
    cmd = shlex.split(junie_cmd) + ([prompt] if prompt else [])
    return _print_and_return(cmd, timeout=timeout)


def cli_exec(tokens: list[str], timeout: int = 60) -> int:
    if not tokens:
        print("Keine Befehls-Tokens für --exec angegeben.")
        return 2
    return _print_and_return(tokens, timeout=timeout)


def parse_external_argv(argv: list[str]) -> tuple[argparse.Namespace, str | None, str | None, list[str]]:
    pr_pair: tuple[str, str] | None = None
    exec_tokens: list[str] = []
    filtered: list[str] = []

    i = 0
    while i < len(argv):
        arg = argv[i]
        if arg == "--exec":
            exec_tokens = argv[i + 1:]
            break
        m = re.fullmatch(r"--create-pr-([^-]+(?:\.[^.]+)?)\.\.(.+)", arg)
        if m:
            pr_pair = (m.group(1), m.group(2))
        else:
            filtered.append(arg)
        i += 1

    parser = argparse.ArgumentParser(description="Git, GH, Wrangler, Neon & AI Studio (TUI + CLI)")

    # Git
    parser.add_argument("--git-status", action="store_true", help="Git-Status anzeigen")
    parser.add_argument("--git-commit", metavar="MSG", help="Alle Änderungen stagen und committen")
    parser.add_argument("--git-push", metavar="BRANCH", nargs="?", const="", help="Git Push (optional Branch)")
    parser.add_argument("--git-pull", metavar="BRANCH", nargs="?", const="", help="Git Pull (optional Branch)")

    # Pull Requests
    parser.add_argument("--create-pr", metavar="BASE..HEAD", help="PR mit Auto-Text erstellen")
    parser.add_argument("--pr-title", help="Optionaler PR-Titel")
    parser.add_argument("--draft", action="store_true", help="PR als Draft anlegen")
    parser.add_argument("--pr-ready", metavar="HEAD", nargs="?", const="", help="PR als ready markieren")
    parser.add_argument("--pr-checks", action="store_true", help="PR-Checks prüfen")
    parser.add_argument("--pr-merge", metavar="HEAD", nargs="?", const="", help="PR mergen")

    # Actions
    parser.add_argument("--run-workflow", metavar="FILE", help="GitHub Action starten")
    parser.add_argument("--ref", help="Git-Ref für --run-workflow")
    parser.add_argument("--workflow-opts", help="Zusätzliche Optionen für --run-workflow")
    parser.add_argument("--list-runs", metavar="LIMIT", nargs="?", const="10", type=int, help="Workflow-Runs auflisten")
    parser.add_argument("--watch-run", action="store_true", help="Letzten Workflow-Run beobachten")

    # Releases
    parser.add_argument("--release-notes", metavar="TAG", help="Lokale Release Notes auf stdout ausgeben")
    parser.add_argument("--create-release", metavar="TAG", help="Release mit Auto-Notes erstellen")
    parser.add_argument("--prev-tag", help="Vorheriger Tag für Release Notes")
    parser.add_argument("--asset", help="Optionales Release-Asset")

    # Wrangler
    parser.add_argument("--wrangler-dev", metavar="ENV", nargs="?", const="default", help="Wrangler Dev")
    parser.add_argument("--wrangler-deploy", metavar="ENV", nargs="?", const="default", help="Wrangler Deploy")
    parser.add_argument("--wrangler-tail", metavar="ENV", nargs="?", const="default", help="Wrangler Tail")

    # Neon DB
    parser.add_argument("--neon-branches", action="store_true", help="Neon Branches auflisten")
    parser.add_argument("--neon-create-branch", metavar="NAME", help="Neuen Neon Branch erstellen")
    parser.add_argument("--parent", default="main", help="Parent-Branch für --neon-create-branch")
    parser.add_argument("--neon-conn", metavar="BRANCH", help="Neon Connection String ausgeben")
    parser.add_argument("--neon-project", help="Neon Project ID (oder NEON_PROJECT_ID)")
    parser.add_argument("--pooled", action="store_true", help="Pooled Neon Connection String")
    parser.add_argument("--secrets", action="store_true", help="Secrets bei Neon Connection String erlauben")

    # KI-Agenten
    parser.add_argument("--copilot", metavar="PROMPT", help="GitHub Copilot CLI ausführen")
    parser.add_argument("--junie", metavar="PROMPT", help="Junie-Hook ausführen")

    # Timeout
    parser.add_argument("--timeout", type=int, default=60, help="Command-Timeout in Sekunden")

    args = parser.parse_args(filtered)

    base, head = pr_pair if pr_pair else (None, None)
    if args.create_pr and ".." in args.create_pr:
        base, head = args.create_pr.split("..", 1)
    return args, base, head, exec_tokens


# --- Textual TUI ---

class ConfirmModal(ModalScreen[bool]):
    CSS = """
    ConfirmModal { align: center middle; background: rgba(13, 17, 23, 0.75); }
    #confirm_dialog { width: 64; height: auto; background: #161b22; border: round #f85149; padding: 1 2; }
    #confirm_title { text-style: bold; color: #f85149; margin-bottom: 1; }
    #confirm_cmd { background: #0d1117; border: solid #30363d; padding: 1; margin: 1 0; color: #39d353; }
    #confirm_buttons { height: auto; align: right middle; margin-top: 1; }
    #confirm_buttons Button { margin-left: 1; }
    """

    def __init__(self, title: str, cmd: list[str] | list[list[str]]) -> None:
        super().__init__()
        self.dialog_title = title
        commands = cmd if cmd and isinstance(cmd[0], list) else [cmd]
        self.cmd_str = "\n".join(f"$ {shlex.join(command)}" for command in commands)

    def compose(self) -> ComposeResult:
        with Vertical(id="confirm_dialog"):
            yield Label(f"Warnung: {self.dialog_title}", id="confirm_title")
            yield Static(self.cmd_str, id="confirm_cmd")
            with Horizontal(id="confirm_buttons"):
                yield Button("Abbrechen", id="cancel")
                yield Button("Ausführen", id="ok", variant="error")

    def on_button_pressed(self, event: Button.Pressed) -> None:
        self.dismiss(event.button.id == "ok")


class GitGhProTUI(App):
    TITLE = "Git, GitHub, Cloudflare & Neon Studio"
    SUB_TITLE = "Mausbedienbares Multi-Tab DevOps-Center"

    CSS = """
    Screen { background: #0d1117; color: #c9d1d9; layout: vertical; }
    Header { background: #161b22; color: #58a6ff; border-bottom: solid #30363d; }
    #status_bar { height: 3; background: #161b22; border-bottom: solid #21262d; padding: 0 2; content-align: left middle; }
    #main_tabs { height: 1fr; }
    .tab_container { padding: 1 3; height: 1fr; }
    .panel_box { background: #161b22; border: round #30363d; padding: 1 2; margin-bottom: 1; height: auto; }
    .section_title { text-style: bold; color: #58a6ff; margin-bottom: 1; }
    .field_label { color: #8b949e; margin-top: 1; text-style: bold; }
    .btn_row { height: auto; margin-top: 1; }
    .btn_row Button { margin-right: 1; }
    #pr_body, #rel_notes_area { height: 8; margin-top: 1; }
    #explorer_container { height: 1fr; }
    #sidebar { width: 32; background: #161b22; border: round #30363d; padding: 1; margin-right: 1; }
    #cmd_list { height: 1fr; border: solid #21262d; background: #0d1117; }
    #detail_pane { width: 1fr; background: #161b22; border: round #30363d; padding: 1 2; }
    #cmd_preview { background: #0d1117; border: tall #238636; padding: 0 1; margin: 1 0; color: #39d353; }
    #console_box { height: 10; background: #0d1117; border-top: solid #58a6ff; padding: 0 2 1 2; }
    #output_log { height: 1fr; background: #010409; border: solid #21262d; padding: 0 1; }
    """

    BINDINGS = [
        ("q", "quit", "Beenden"),
        ("r", "refresh_status", "Aktualisieren"),
        ("l", "clear_log", "Konsole leeren"),
    ]

    def __init__(self) -> None:
        super().__init__()
        self.selected_tool = "git"
        self.selected_subcmd = "status"
        self.active_cancel_event: threading.Event | None = None
        self.pull_requests: list[dict] = []
        self.github_repository = ""
        self.all_commands: list[tuple[str, str]] = [
            ("git", "status"), ("git", "commit"), ("git", "push"), ("git", "pull"),
            ("gh", "auth status"), ("gh", "pr list"), ("gh", "pr create"), ("gh", "pr checks"), ("gh", "run list"), ("gh", "release create"),
            ("wrangler", "dev"), ("wrangler", "deploy"), ("wrangler", "tail"),
            ("neon", "branches list"), ("neon", "branches create"), ("neon", "connection-string"),
        ]

    def compose(self) -> ComposeResult:
        yield Header(show_clock=True)
        yield Static("Lade Status...", id="status_bar")

        with TabbedContent(id="main_tabs"):
            with TabPane("Git", id="tab_git"):
                with Vertical(classes="tab_container"):
                    with Vertical(classes="panel_box"):
                        yield Label("Lokaler Git Branch & Workspace", classes="section_title")
                        yield Label("Branch:", classes="field_label")
                        yield Select([("main", "main")], value="main", id="git_branch", allow_blank=False)
                        yield Label("Commit-Nachricht:", classes="field_label")
                        yield Input(placeholder="feat: ...", id="git_msg")
                        with Horizontal(classes="btn_row"):
                            yield Button("Status", id="wf_status")
                            yield Button("Stage & Commit", id="wf_commit", variant="primary")
                            yield Button("Push", id="wf_push", variant="success")
                            yield Button("Pull", id="wf_pull")

            with TabPane("Pull Requests", id="tab_prs"):
                with Vertical(classes="tab_container"):
                    with Horizontal(classes="panel_box"):
                        with Vertical():
                            yield Label("Base:", classes="field_label")
                            yield Select([("develop", "develop")], value="develop", id="pr_base", allow_blank=False)
                        with Vertical():
                            yield Label("Head:", classes="field_label")
                            yield Select([("develop", "develop")], value="develop", id="pr_head", allow_blank=False)
                        yield Static("Aktueller Branch: wird ermittelt …", id="pr_current_branch")
                    with Vertical(classes="panel_box"):
                        yield Label("PR-Titel:", classes="field_label")
                        yield Input(id="pr_title")
                        yield Label("Automatischer PR-Body:", classes="field_label")
                        yield TextArea(id="pr_body")
                        with Horizontal(classes="btn_row"):
                            yield Button("Auto-PR aus Commits", id="wf_pr_auto")
                            yield Button("Pull Request erstellen", id="wf_pr_create", variant="success")
                            yield Button("Draft PR", id="wf_pr_draft")
                            yield Button("PRs aktualisieren", id="wf_pr_list")
                            yield Button("Diagnose", id="wf_pr_diagnose")
                            yield Button("GitHub-Anmeldung prüfen", id="wf_gh_auth")
                        yield Label("Pull-Request-Status:", classes="field_label")
                        yield Select([("Offen", "open"), ("Geschlossen", "closed"), ("Gemergt", "merged"), ("Alle", "all")],
                                     value="open", id="pr_state", allow_blank=False)
                        yield Static("PR-Übersicht wird geladen …", id="pr_overview", markup=False)
                        yield Static("Noch keine Repository-Diagnose ausgeführt.", id="pr_diagnostics", markup=False)
                        yield Label("PR auswählen:", classes="field_label")
                        yield Select([("Liste aktualisieren", "")], value="", id="pr_select", allow_blank=True)
                        yield Label("PR-Nummer für Details:", classes="field_label")
                        yield Input(placeholder="z. B. 42", id="pr_number")
                        yield Static("Pull-Request-Details werden hier angezeigt.", id="pr_details", markup=False)
                        with Horizontal(classes="btn_row"):
                            yield Button("Im Browser öffnen", id="wf_pr_open")
                            yield Button("Checks & Review", id="wf_pr_checks")
                            yield Button("Geänderte Dateien", id="wf_pr_diff")
                            yield Button("Ready", id="wf_pr_ready", variant="primary")
                            yield Button("Merge", id="wf_pr_merge", variant="warning")

            with TabPane("Actions", id="tab_actions"):
                with Vertical(classes="tab_container"):
                    with Vertical(classes="panel_box"):
                        yield Label("Workflow-Datei:", classes="field_label")
                        yield Select([("ci.yml", "ci.yml")], id="wf_action_name", allow_blank=True)
                        yield Label("Optionen:", classes="field_label")
                        yield Input(placeholder="--ref main", id="wf_action_opts")
                        with Horizontal(classes="btn_row"):
                            yield Button("Workflow starten", id="wf_run_action", variant="primary")
                            yield Button("Runs anzeigen", id="wf_list_runs")
                            yield Button("Watch", id="wf_watch_run")

            with TabPane("Releases", id="tab_releases"):
                with Vertical(classes="tab_container"):
                    with Vertical(classes="panel_box"):
                        yield Label("Vorgänger-Tag:", classes="field_label")
                        yield Select([("HEAD", "")], value="", id="rel_prev_tag", allow_blank=False)
                        yield Label("Neuer Tag:", classes="field_label")
                        yield Input(placeholder="v1.2.0", id="rel_tag")
                        yield Label("Asset (optional):", classes="field_label")
                        yield Input(placeholder="./dist/app.zip", id="rel_asset")
                        yield Label("Release Notes:", classes="field_label")
                        yield TextArea(id="rel_notes_area")
                        with Horizontal(classes="btn_row"):
                            yield Button("Notes generieren", id="wf_rel_notes")
                            yield Button("Release erstellen", id="wf_rel_create", variant="success")

            with TabPane("Wrangler", id="tab_wrangler"):
                with Vertical(classes="tab_container"):
                    with Vertical(classes="panel_box"):
                        yield Label(f"Arbeitsverzeichnis: {IMAGE_WORKER_DIR}", classes="field_label")
                        yield Label("Environment:", classes="field_label")
                        yield Select([("default", "default")], value="default", id="wrangler_env", allow_blank=False)
                        with Horizontal(classes="btn_row"):
                            yield Button("Dev", id="wr_dev")
                            yield Button("Deploy", id="wr_deploy", variant="warning")
                            yield Button("Tail", id="wr_tail")

            with TabPane("Neon DB", id="tab_neon"):
                with Vertical(classes="tab_container"):
                    with Vertical(classes="panel_box"):
                        yield Label("Neon Project ID (optional, Standard: NEON_PROJECT_ID):", classes="field_label")
                        yield Input(value=os.environ.get("NEON_PROJECT_ID", ""), id="neon_project_id")
                        yield Label("Branch:", classes="field_label")
                        yield Select([("main", "main")], value="main", id="neon_branch", allow_blank=False)
                        yield Label("Neuer Branch-Name (optional):", classes="field_label")
                        yield Input(placeholder="preview/pr-42", id="neon_new_branch")
                        with Horizontal(classes="btn_row"):
                            yield Button("CLI-/Konto-Status", id="neon_status")
                            yield Button("Branches laden", id="neon_list_branches")
                            yield Button("Branch erstellen", id="neon_create_branch", variant="primary")
                            yield Button("Connection String (safe)", id="neon_conn_safe", variant="success")
                    with Vertical(classes="panel_box"):
                        yield Label("Neon-Verbindung", classes="section_title")
                        yield Static(
                            f"CLI: {detect_neon_cli() or 'nicht installiert'} · Project ID: {os.environ.get('NEON_PROJECT_ID') or 'nicht ausgewählt'} · "
                            f"Datenbank-Endpunkt: {describe_database_connection()}",
                            id="neon_dashboard"
                        )
                        with Horizontal(classes="btn_row"):
                            yield Select([(label, label) for label in NEON_INSPECTION_QUERIES], value="Verbindung", id="neon_inspect_kind", allow_blank=False)
                            yield Button("Auswahl untersuchen", id="neon_inspect")
                        yield Label("Schreibgeschützte SQL-Konsole (max. 200 Ergebniszeilen, 10 Sekunden)", classes="field_label")
                        yield TextArea("SELECT current_database(), current_schema()", id="neon_sql_input")
                        with Horizontal(classes="btn_row"):
                            yield Button("SQL nur lesend ausführen", id="neon_sql_run", variant="primary")
                        yield RichLog(id="neon_sql_output", highlight=False, markup=False)

            with TabPane("Capacitor", id="tab_capacitor"):
                with Vertical(classes="tab_container"):
                    with Vertical(classes="panel_box"):
                        yield Label("Capacitor- und Android-Status", classes="section_title")
                        yield Static("Status noch nicht geprüft.", id="cap_status")
                        yield Label("Der Debug-Build verwendet android/gradlew über das vorhandene npm-Skript. Ergebnis: android/app/build/outputs/apk/debug/app-debug.apk.")
                        with Horizontal(classes="btn_row"):
                            yield Button("Status prüfen", id="cap_status_refresh")
                            yield Button("Web-App bauen", id="cap_web_build")
                            yield Button("Capacitor synchronisieren", id="cap_sync")
                            yield Button("Debug-APK bauen", id="cap_debug", variant="primary")
                            yield Button("Android-Projekt öffnen", id="cap_open")
                            yield Button("ADB-Geräte anzeigen", id="cap_devices")
                            yield Button("Debug-APK installieren", id="cap_install", variant="success")
                            yield Button("APK-Ordner öffnen", id="cap_open_apk")

            with TabPane("KI & Explorer", id="tab_ai_explorer"):
                with Horizontal(id="explorer_container", classes="tab_container"):
                    with Vertical(id="sidebar"):
                        with Horizontal():
                            yield Select(
                                [("Alle", "all"), ("Git", "git"), ("GH", "gh"), ("Wrangler", "wrangler"), ("Neon", "neon")],
                                value="all", id="tool_filter", allow_blank=False,
                            )
                            yield Input(placeholder="Suchen...", id="cmd_search")
                        yield ListView(id="cmd_list")
                    with Vertical(id="detail_pane"):
                        yield Label("KI-Prompt:", classes="section_title")
                        yield Input(placeholder="Prompt für Copilot CLI / Junie", id="ai_prompt")
                        with Horizontal(classes="btn_row"):
                            yield Button("Copilot CLI", id="ai_copilot", variant="primary")
                            yield Button("Junie (Hook)", id="ai_junie")
                        yield Label("Befehl:", classes="field_label")
                        yield Static("$ git status", id="cmd_preview")
                        with Horizontal():
                            yield Input(placeholder="Flags", id="cmd_args")
                            yield Button("Ausführen", id="btn_run_explorer", variant="success")
                        yield RichLog(id="help_view", highlight=True, markup=False)

        with Vertical(id="console_box"):
            yield RichLog(id="output_log", highlight=True, markup=True)
            yield Button("Laufenden Befehl abbrechen", id="cancel_command")
        yield Footer()

    def on_mount(self) -> None:
        self.refresh_dropdowns()
        self.refresh_command_list()
        self.refresh_pull_requests("open")
        self.action_refresh_status()

    @work(thread=True)
    def refresh_dropdowns(self) -> None:
        branches = discover_branches()
        _, current = run_cmd(["git", "branch", "--show-current"], timeout=5)
        workflows = discover_workflows()
        tags = discover_tags()
        envs = discover_wrangler_envs()

        def _apply() -> None:
            opts = [(b, b) for b in branches]
            self.query_one("#git_branch", Select).set_options(opts)
            target_options = opts if "develop" in branches else [("Ziel-Branch auswählen", "__select_target__"), *opts]
            self.query_one("#pr_base", Select).set_options(target_options)
            self.query_one("#pr_head", Select).set_options(opts)
            base = default_pr_target(branches)
            head = current.strip() if current.strip() in branches else (branches[0] if branches else "")
            self.query_one("#pr_current_branch", Static).update(f"Aktueller Branch: {current.strip() or 'nicht verfügbar'}")
            self.query_one("#pr_base", Select).value = base
            if head:
                self.query_one("#pr_head", Select).value = head
            if workflows:
                self.query_one("#wf_action_name", Select).set_options([(w, w) for w in workflows])
            self.query_one("#rel_prev_tag", Select).set_options([("HEAD", "")] + [(t, t) for t in tags])
            self.query_one("#wrangler_env", Select).set_options([(e, e) for e in envs])

        self.call_from_thread(_apply)

    @work(thread=True, exclusive=True)
    def action_refresh_status(self) -> None:
        _, branch = run_cmd(["git", "branch", "--show-current"], timeout=5)
        neon_cli = detect_neon_cli()
        neon_ok, _ = run_cmd([neon_cli, "--version"], timeout=8) if neon_cli else (127, "")
        text = (
            f"[bold green]Branch:[/] {branch or '-'} | "
            f"[bold cyan]Neon CLI:[/] {neon_cli or 'fehlt'} ({'installiert' if neon_ok == 0 else 'prüfen'})"
        )
        self.update_ui_widget("#status_bar", text)

    def update_ui_widget(self, selector: str, value, widget_type=Static, method: str = "update") -> None:
        def _apply() -> None:
            widget = self.query_one(selector, widget_type)
            getattr(widget, method)(value)
        self.call_from_thread(_apply)

    @work(thread=True, exclusive=True)
    def refresh_neon_branches(self, project_id: str | None) -> None:
        code, output = run_cmd(neon_cmd(["branches", "list", "-o", "json"], project_id=project_id), timeout=45)
        if code != 0:
            self.call_from_thread(self.log_out, f"[red]Neon-Branches konnten nicht geladen werden (Exit {code}). Prüfe CLI-Anmeldung und Projekt-ID.[/]\n{output}")
            self.update_ui_widget("#neon_dashboard", f"Neon-Branch-Abfrage fehlgeschlagen (Exit {code}).")
            return
        try:
            options = parse_neon_branch_options(output)
        except ValueError as error:
            self.call_from_thread(self.log_out, f"[red]{error}[/]\n{output}")
            self.update_ui_widget("#neon_dashboard", "Neon hat ein unerwartetes Branchformat geliefert; siehe Konsolenausgabe.")
            return
        if not options:
            def _no_branches() -> None:
                branch_select = self.query_one("#neon_branch", Select)
                branch_select.set_options([("Keine Branches verfügbar", "__no_branch__")])
                branch_select.value = "__no_branch__"
                self.query_one("#neon_dashboard", Static).update("Keine Neon-Branches für dieses Projekt gefunden.")
            self.call_from_thread(_no_branches)
            return
        choices = [(label, value) for label, value, _details in options]
        default = next((value for label, value, details in options if details.get("current") or details.get("is_default") or details.get("primary")), options[0][1])
        dashboard = f"Branches: {len(options)} · Auswahl: {default} · Project ID: {project_id or os.environ.get('NEON_PROJECT_ID') or 'CLI-Standard'} · Datenbank-Endpunkt: {describe_database_connection()}"
        details_json = json.dumps([details for _, _, details in options], ensure_ascii=False, indent=2)
        def _apply_branches() -> None:
            branch_select = self.query_one("#neon_branch", Select)
            branch_select.set_options(choices)
            branch_select.value = default
            self.query_one("#neon_dashboard", Static).update(dashboard)
            self.query_one("#neon_sql_output", RichLog).write(details_json)
        self.call_from_thread(_apply_branches)

    @work(thread=True, exclusive=True)
    def run_neon_query(self, query: str, label: str) -> None:
        try:
            sql = validate_read_only_query(query)
            db_env = build_database_env()
        except ValueError as error:
            self.call_from_thread(self.log_out, f"[red]{error}[/]")
            return
        if not shutil.which("psql"):
            self.call_from_thread(self.log_out, "[red]psql fehlt. Installiere den PostgreSQL-Client und starte die TUI mit DATABASE_URL in der Umgebung.[/]")
            return
        self.update_ui_widget("#neon_dashboard", f"Verbinde zu Neon für „{label}“ … (Verbindungszeichenfolge bleibt verborgen)")
        self.call_from_thread(self.log_out, f"[bold cyan]Neon SQL: {label} · nur lesend · DATABASE_URL verborgen[/]")
        self.active_cancel_event = threading.Event()
        code, output = run_cmd(
            ["psql", "--no-psqlrc", "--no-password", "--quiet", "--set=ON_ERROR_STOP=1", "--pset=pager=off", "--pset=footer=off"],
            timeout=15,
            env=db_env,
            input_text=sql,
            cancel_event=self.active_cancel_event
        )
        dashboard = f"Verbindung OK · {label}" if code == 0 else f"Verbindung/Abfrage fehlgeschlagen (Exit {code}) · {label}"
        self.update_ui_widget("#neon_dashboard", dashboard)
        self.update_ui_widget("#neon_sql_output", output or ("Abfrage erfolgreich, keine Zeilen zurückgegeben." if code == 0 else "Keine weitere Fehlermeldung verfügbar."), RichLog, "write")
        self.active_cancel_event = None

    @work(thread=True, exclusive=True)
    def refresh_capacitor_status(self) -> None:
        try:
            package = json.loads((PROJECT_ROOT / "package.json").read_text(encoding="utf-8"))
            config = json.loads((PROJECT_ROOT / "capacitor.config.json").read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as error:
            self.update_ui_widget("#cap_status", f"Konfiguration konnte nicht gelesen werden: {error}")
            return
        dependencies = package.get("dependencies", {}) | package.get("devDependencies", {})
        cap_version = "nicht installiert"
        try:
            installed = json.loads((PROJECT_ROOT / "node_modules/@capacitor/core/package.json").read_text(encoding="utf-8"))
            cap_version = installed.get("version", "unbekannt")
        except (OSError, json.JSONDecodeError):
            pass
        java_code, java_output = run_cmd(["java", "-version"], timeout=10)
        gradle_path = PROJECT_ROOT / "android/gradlew"
        gradle_code, gradle_output = run_cmd(["./gradlew", "--version"], timeout=45, cwd=PROJECT_ROOT / "android") if gradle_path.is_file() else (127, "Wrapper fehlt")
        adb_code, adb_output = run_cmd(["adb", "version"], timeout=10)
        sdk_path = os.environ.get("ANDROID_SDK_ROOT") or os.environ.get("ANDROID_HOME")
        sdk_state = "konfiguriert" if sdk_path and Path(sdk_path).is_dir() else "nicht erkannt"
        apk = PROJECT_ROOT / DEBUG_APK_RELATIVE_PATH
        apk_state = f"vorhanden ({apk.stat().st_size:,} Bytes)" if verify_debug_apk(apk) else "noch nicht gebaut"
        lines = [
            f"Capacitor {cap_version} (package.json: {dependencies.get('@capacitor/core', 'nicht eingetragen')})",
            f"App-ID: {config.get('appId', 'unbekannt')} · Version: {package.get('version', 'unbekannt')} · Debug-ID: {config.get('appId', 'unbekannt')}.debug",
            f"Android-Projekt: {'vorhanden' if (PROJECT_ROOT / 'android').is_dir() else 'fehlt'} · Web-Build: {'vorhanden' if (PROJECT_ROOT / 'dist/index.html').is_file() else 'fehlt'}",
            f"Android SDK: {sdk_state} · Google-Services-Konfiguration: {'vorhanden' if (PROJECT_ROOT / 'android/app/google-services.json').is_file() else 'fehlt (lokaler Debug-Build ist weiterhin möglich)'}",
            f"Java: {'OK' if java_code == 0 else 'fehlt'} · {java_output.splitlines()[0] if java_output else ''}",
            f"Gradle-Wrapper: {'OK' if gradle_code == 0 else 'nicht ausführbar'} · {next((line.strip() for line in gradle_output.splitlines() if 'Gradle ' in line), '')}",
            f"ADB: {'OK' if adb_code == 0 else 'fehlt'} · {adb_output.splitlines()[0] if adb_output else ''}",
            f"Debug-APK: {apk_state} · {apk}"
        ]
        self.update_ui_widget("#cap_status", "\n".join(lines))

    @work(thread=True, exclusive=True)
    def build_debug_apk(self) -> None:
        apk = PROJECT_ROOT / DEBUG_APK_RELATIVE_PATH
        self.call_from_thread(self.log_out, f"[bold cyan]Web-Build → Capacitor-Sync → android/gradlew assembleDebug · cwd: {PROJECT_ROOT}[/]")
        self.active_cancel_event = threading.Event()
        code, output = run_cmd(CAPACITOR_DEBUG_BUILD_COMMAND, timeout=900, cancel_event=self.active_cancel_event)
        if code != 0:
            self.call_from_thread(self.log_out, f"[bold red]Debug-APK-Build fehlgeschlagen (Exit {code}).[/]\n{output}")
            self.active_cancel_event = None
            return
        if not verify_debug_apk(apk):
            self.call_from_thread(self.log_out, f"[bold red]Build meldete Erfolg, aber die APK fehlt oder ist leer: {apk}[/]")
            self.active_cancel_event = None
            return
        self.call_from_thread(self.log_out, f"[bold green]Debug-APK erstellt und geprüft ({apk.stat().st_size:,} Bytes): {apk}[/]\n{output}")
        self.active_cancel_event = None
        self.call_from_thread(self.refresh_capacitor_status)

    @work(thread=True, exclusive=True)
    def refresh_pull_requests(self, state: str = "open") -> None:
        cancel_event = threading.Event()
        self.active_cancel_event = cancel_event
        self.github_repository = ""
        try:
            self.github_repository = discover_github_repository()
            selected_state = state
            code, out = run_cmd(pull_request_list_command(self.github_repository, selected_state), timeout=90, cancel_event=cancel_event)
        except (RuntimeError, ValueError) as error:
            code, out, selected_state = 2, str(error), state or "open"
        if self.active_cancel_event is cancel_event:
            self.active_cancel_event = None
        if code != 0:
            self.update_ui_widget("#pr_overview", f"GitHub konnte Pull Requests nicht laden (Exit {code}).\n{out}")
            self.pull_requests = []
            def clear_pr_selector() -> None:
                selector = self.query_one("#pr_select", Select)
                selector.set_options([("Pull Requests nicht verfügbar", "")])
                selector.value = ""
            self.call_from_thread(clear_pr_selector)
            self.update_ui_widget("#pr_details", "Details nicht verfügbar.")
            self.update_ui_widget("#pr_diagnostics", f"Repository: {self.github_repository or 'nicht erkannt'} · API-Fehler: {redact_github_secrets(out or 'unbekannter Fehler')}")
            return
        try:
            self.pull_requests = parse_pull_requests(out, selected_state)
            summary = build_pull_request_overview(out, selected_state)
        except ValueError as error:
            summary = str(error)
            self.pull_requests = []
        self.update_ui_widget("#pr_overview", summary)
        options = [(f"#{pr.get('number')} · {str(pr.get('title') or '(ohne Titel)')[:90]}", str(pr.get("number"))) for pr in self.pull_requests]
        selected_number = str(self.pull_requests[0].get("number", "")) if self.pull_requests else ""
        repository = self.github_repository
        def update_pr_list() -> None:
            selector = self.query_one("#pr_select", Select)
            selector.set_options(options or [("Keine Pull Requests gefunden", "")])
            selector.value = selected_number
            if selected_number:
                self.query_one("#pr_number", Input).value = selected_number
                self.show_pull_request_details(selected_number, repository)
            else:
                self.query_one("#pr_details", Static).update("Keine passenden Pull Requests vorhanden.")
        self.call_from_thread(update_pr_list)
        self.update_ui_widget("#pr_diagnostics", f"Repository: {self.github_repository} · Filter: {selected_state} · zurückgegeben: {len(self.pull_requests)}")

    @work(thread=True, exclusive=True)
    def diagnose_pull_requests(self) -> None:
        lines = []
        remote_code, remote_url = run_cmd(["git", "remote", "get-url", "origin"], timeout=8)
        branch_code, branch = run_cmd(["git", "branch", "--show-current"], timeout=8)
        repository = ""
        if remote_code == 0:
            try:
                repository = parse_github_repository(remote_url.splitlines()[0])
            except (IndexError, ValueError) as error:
                lines.append(f"Remote-URL: {error}")
        if not repository:
            try:
                repository = discover_github_repository()
            except RuntimeError as error:
                lines.append(f"Repository-Erkennung fehlgeschlagen: {error}")
        authenticated, auth_output = github_auth_status()
        lines.extend([
            f"Remote: {remote_url.splitlines()[0] if remote_code == 0 and remote_url else 'nicht verfügbar'}",
            f"Repository: {repository or 'nicht erkannt'}",
            f"Aktueller Branch: {branch.strip() if branch_code == 0 else 'nicht verfügbar'}",
            f"GitHub-Anmeldung: {'verfügbar' if authenticated else 'fehlt/ungültig'}{'' if authenticated or not auth_output else f' · {auth_output.strip()}'}"
        ])
        api_status = "nicht geprüft"
        pr_count = "nicht geprüft"
        if repository and authenticated:
            api_code, api_output = run_cmd(["gh", "api", f"repos/{repository}", "--jq", ".full_name"], timeout=30)
            api_status = f"erreichbar ({api_output.strip()})" if api_code == 0 else f"Fehler: {api_output.strip() or 'API-Request fehlgeschlagen'}"
            list_code, list_output = run_cmd(pull_request_list_command(repository, "open", limit=100), timeout=60)
            if list_code == 0:
                try:
                    pr_count = str(len(parse_pull_requests(list_output, "open")))
                except ValueError as error:
                    pr_count = f"Antwortfehler: {error}"
            else:
                pr_count = f"Fehler: {list_output.strip() or 'Pull-Request-Abfrage fehlgeschlagen'}"
        lines.extend([f"API: {api_status}", f"PR-API-Berechtigung/Abfrage: {pr_count}"])
        self.update_ui_widget("#pr_diagnostics", "\n".join(redact_github_secrets(line) for line in lines))

    @work(thread=True, exclusive=True)
    def show_pull_request_details(self, number: str, repository: str | None = None) -> None:
        if not str(number).isdigit() or int(number) < 1:
            self.update_ui_widget("#pr_details", "Bitte eine gültige PR-Nummer auswählen.")
            return
        try:
            target_repository = repository or self.github_repository or discover_github_repository()
        except (RuntimeError, ValueError) as error:
            self.update_ui_widget("#pr_details", f"Repository konnte nicht erkannt werden: {error}")
            return
        code, output = run_cmd(pull_request_details_command(target_repository, int(number)), timeout=60)
        if code != 0:
            self.update_ui_widget("#pr_details", f"PR #{number} konnte nicht geladen werden: {redact_github_secrets(output or 'GitHub-API-Fehler')}")
            return
        try:
            details = build_pull_request_details(output)
        except ValueError as error:
            details = str(error)
        self.update_ui_widget("#pr_details", details)

    @work(thread=True, exclusive=True)
    def prepare_pull_request(self, base: str, head: str, title: str, body: str, draft: bool = False) -> None:
        def checked_run(command: list[str], timeout: int) -> tuple[int, str]:
            cancel_event = threading.Event()
            self.active_cancel_event = cancel_event
            result = run_cmd(command, timeout=timeout, cancel_event=cancel_event)
            if self.active_cancel_event is cancel_event:
                self.active_cancel_event = None
            return result

        if base == "__select_target__":
            self.call_from_thread(self.log_out, "[red]Bitte vor dem Erstellen ausdrücklich einen Ziel-Branch auswählen.[/]")
            return
        if base == head:
            self.call_from_thread(self.log_out, "[red]Base- und Head-Branch müssen verschieden sein.[/]")
            return
        try:
            repository = discover_github_repository()
        except (RuntimeError, ValueError) as error:
            self.call_from_thread(self.log_out, f"[red]GitHub-Repository konnte nicht erkannt werden: {redact_github_secrets(str(error))}[/]")
            return
        authenticated, auth_output = github_auth_status()
        if not authenticated:
            self.call_from_thread(self.log_out, f"[red]GitHub-Anmeldung fehlt oder ist ungültig. Führe `gh auth login` aus. {redact_github_secrets(auth_output)}[/]")
            return
        code, dirty = checked_run(["git", "status", "--porcelain"], 10)
        if code != 0:
            self.call_from_thread(self.log_out, f"[red]Git-Status konnte nicht geprüft werden: {dirty}[/]")
            return
        if dirty:
            self.call_from_thread(self.log_out, "[red]PR abgebrochen: Es gibt nicht gespeicherte Änderungen. Bitte erst committen oder Änderungen separat sichern.[/]")
            return
        for ref in (base, head):
            ref_code, ref_out = checked_run(["git", "rev-parse", "--verify", f"{ref}^{{commit}}"], 10)
            if ref_code != 0:
                self.call_from_thread(self.log_out, f"[red]Branch „{ref}“ ist lokal nicht verfügbar: {ref_out}[/]")
                return
        count_code, commits = checked_run(["git", "rev-list", "--count", f"{base}..{head}"], 10)
        if count_code != 0 or not commits.strip().isdigit():
            self.call_from_thread(self.log_out, f"[red]Branch-Vergleich fehlgeschlagen: {commits}[/]")
            return
        if int(commits.strip()) < 1:
            self.call_from_thread(self.log_out, "[yellow]Es gibt keine Commits im Head-Branch gegenüber der Base.[/]")
            return
        local_commit_code, local_commit = checked_run(["git", "rev-parse", "--verify", f"{head}^{{commit}}"], 10)
        if local_commit_code != 0:
            self.call_from_thread(self.log_out, f"[red]Lokaler Head-Commit konnte nicht gelesen werden: {local_commit}[/]")
            return
        remote_code, remote_out = checked_run(["git", "ls-remote", "--exit-code", "origin", f"refs/heads/{head}"], 25)
        if remote_code == 0:
            remote_commit = remote_out.split()[0] if remote_out.split() else ""
            try:
                needs_push = remote_branch_needs_push(local_commit, remote_commit)
            except ValueError as error:
                self.call_from_thread(self.log_out, f"[red]{error}[/]")
                return
            if needs_push:
                self.call_from_thread(self.confirm_pr_push_and_create, head, base, title, body, draft, "Der Remote-Branch enthält nicht denselben Commit wie lokal.", repository)
            else:
                self.call_from_thread(self.confirm_pr_creation, base, head, title, body, draft, repository)
        elif remote_code == 2:
            self.call_from_thread(self.confirm_pr_push_and_create, head, base, title, body, draft, "Der Remote-Branch fehlt.", repository)
        else:
            self.call_from_thread(self.log_out, f"[red]Remote-Branch konnte nicht geprüft werden; es wird nicht gepusht: {remote_out}[/]")

    def confirm_pr_push_and_create(self, head: str, base: str, title: str, body: str, draft: bool, push_reason: str, repository: str) -> None:
        cmd = ["git", "push", "-u", "origin", head]

        def _done(ok: bool | None) -> None:
            if ok:
                self.push_and_create_pull_request(head, base, title, body, draft, repository)
            else:
                self.log_out("[yellow]Push und PR-Erstellung abgebrochen.[/]")

        display_cmd = [cmd, build_pr_create_command(base, head, title, body, draft, repository)]
        self.push_screen(ConfirmModal(f"{push_reason} Push und PR „{title}“ nach {base} erstellen?", display_cmd), _done)

    def confirm_pr_creation(self, base: str, head: str, title: str, body: str, draft: bool, repository: str) -> None:
        cmd = build_pr_create_command(base, head, title, body, draft, repository)

        def _done(ok: bool | None) -> None:
            if ok:
                self.create_pull_request(base, head, title, body, draft, repository)
            else:
                self.log_out("[yellow]PR-Erstellung abgebrochen.[/]")

        self.push_screen(ConfirmModal(f"Pull Request „{title}“ von {head} nach {base} erstellen?", cmd), _done)

    @work(thread=True)
    def create_pull_request(self, base: str, head: str, title: str, body: str, draft: bool, repository: str) -> None:
        cmd = build_pr_create_command(base, head, title, body, draft, repository)
        code, output = run_cmd(cmd, timeout=45)
        self.call_from_thread(self.log_out, f"{'[green]' if code == 0 else '[bold red]Fehler:'}\n{output or 'OK'}[/]")
        if code == 0:
            self.call_from_thread(self.refresh_pull_requests, "open")

    @work(thread=True)
    def push_and_create_pull_request(self, head: str, base: str, title: str, body: str, draft: bool, repository: str) -> None:
        status_code, status = run_cmd(["git", "status", "--porcelain"], timeout=10)
        if status_code != 0 or status:
            self.call_from_thread(self.log_out, f"[bold red]Push abgebrochen: Arbeitsbaum konnte nicht sicher geprüft werden oder ist nicht sauber.[/]\n{status}")
            return
        push_cmd = ["git", "push", "-u", "origin", head]
        self.call_from_thread(self.log_out, f"[bold yellow]$ {' '.join(shlex.quote(part) for part in push_cmd)}[/]")
        code, out = run_cmd(push_cmd, timeout=90)
        self.call_from_thread(self.log_out, f"{'[green]' if code == 0 else '[bold red]Fehler:'}\n{out or 'OK'}[/]")
        if code != 0:
            return
        pr_cmd = build_pr_create_command(base, head, title, body, draft, repository)
        self.call_from_thread(self.log_out, f"[bold yellow]$ {' '.join(shlex.quote(part) for part in pr_cmd)}[/]")
        pr_code, pr_out = run_cmd(pr_cmd, timeout=45)
        self.call_from_thread(self.log_out, f"{'[green]' if pr_code == 0 else '[bold red]Fehler:'}\n{pr_out or 'OK'}[/]")
        if pr_code == 0:
            self.call_from_thread(self.refresh_pull_requests, "open")

    def refresh_command_list(self) -> None:
        lv = self.query_one("#cmd_list", ListView)
        lv.clear()
        q = self.query_one("#cmd_search", Input).value.lower().strip()
        flt = self.query_one("#tool_filter", Select).value
        for tool, sub in self.all_commands:
            if flt != "all" and tool != flt:
                continue
            if not q or q in f"{tool} {sub}".lower():
                item = ListItem(Label(f"[{tool.upper()}] {sub}"))
                item.data_cmd = (tool, sub)  # type: ignore[attr-defined]
                lv.append(item)

    def log_out(self, text: str) -> None:
        self.query_one("#output_log", RichLog).write(text)

    def action_clear_log(self) -> None:
        self.query_one("#output_log", RichLog).clear()

    @work(thread=True)
    def execute_async(self, cmd: list[str], timeout: int = 30) -> None:
        prepared, command_cwd, uses_wrangler = prepare_command(cmd)
        self.call_from_thread(self.log_out, f"[bold yellow]$ {' '.join(shlex.quote(c) for c in prepared)}[/]\n[dim]cwd: {command_cwd}[/]")
        cancel_event = threading.Event()
        self.active_cancel_event = cancel_event
        code, out = run_cmd(prepared, timeout=timeout, cwd=command_cwd, cancel_event=cancel_event)
        tag = "[green]" if code == 0 else f"[bold red]Fehler ({code}):[/]\n[red]"
        if uses_wrangler and code == 127:
            out = f"{out}\nIm image-worker-Verzeichnis bitte Abhängigkeiten installieren und Wrangler-Anmeldung mit `npx wrangler login` prüfen."
        self.call_from_thread(self.log_out, f"{tag}{out or 'OK'}[/]")
        if self.active_cancel_event is cancel_event:
            self.active_cancel_event = None

    def confirm_and_execute(self, title: str, cmd: list[str], timeout: int = 30) -> None:
        def _done(ok: bool | None) -> None:
            if ok:
                self.execute_async(cmd, timeout=timeout)
            else:
                self.log_out("[yellow]Abgebrochen.[/]")

        self.push_screen(ConfirmModal(title, cmd), _done)

    def on_input_changed(self, event: Input.Changed) -> None:
        if event.input.id == "cmd_search":
            self.refresh_command_list()
        elif event.input.id == "cmd_args":
            self.query_one("#cmd_preview", Static).update(
                f"$ {self.selected_tool} {self.selected_subcmd} {event.value.strip()}".strip()
            )

    def on_select_changed(self, event: Select.Changed) -> None:
        if event.select.id == "tool_filter":
            self.refresh_command_list()
        elif event.select.id == "pr_state":
            selected_state = str(event.value or "open")
            self.refresh_pull_requests(selected_state)
        elif event.select.id == "pr_select":
            number = str(event.value or "")
            if number.isdigit():
                self.query_one("#pr_number", Input).value = number
                self.show_pull_request_details(number, self.github_repository)

    def on_list_view_selected(self, event: ListView.Selected) -> None:
        tool, sub = getattr(event.item, "data_cmd", ("git", "status"))
        self.selected_tool, self.selected_subcmd = tool, sub
        self.query_one("#cmd_preview", Static).update(f"$ {tool} {sub}")

    def on_button_pressed(self, event: Button.Pressed) -> None:
        bid = event.button.id
        if bid == "cancel_command":
            if self.active_cancel_event:
                self.active_cancel_event.set()
                self.log_out("[yellow]Abbruch wird angefordert …[/]")
            else:
                self.log_out("[dim]Kein abbrechbarer Befehl läuft.[/]")
        elif bid == "wf_status":
            self.execute_async(["git", "status"])
        elif bid == "wf_commit":
            msg = self.query_one("#git_msg", Input).value.strip() or "Update"
            self.execute_async(["git", "add", "-A"])
            self.execute_async(["git", "commit", "-m", msg])
        elif bid == "wf_push":
            b = str(self.query_one("#git_branch", Select).value or "")
            self.execute_async(["git", "push", "origin", b])
        elif bid == "wf_pull":
            b = str(self.query_one("#git_branch", Select).value or "")
            self.execute_async(["git", "pull", "origin", b])
        elif bid == "wf_pr_auto":
            base = str(self.query_one("#pr_base", Select).value or "develop")
            head = str(self.query_one("#pr_head", Select).value or "")
            if base == "__select_target__":
                self.log_out("[red]Bitte zuerst einen Ziel-Branch auswählen.[/]")
                return
            title, body = build_auto_pr_content(base, head)
            self.query_one("#pr_title", Input).value = title
            self.query_one("#pr_body", TextArea).load_text(body)
        elif bid == "wf_pr_draft":
            base = str(self.query_one("#pr_base", Select).value or "develop")
            head = str(self.query_one("#pr_head", Select).value or "")
            if base == "__select_target__":
                self.log_out("[red]Bitte zuerst einen Ziel-Branch auswählen.[/]")
                return
            title = self.query_one("#pr_title", Input).value.strip() or build_auto_pr_content(base, head)[0]
            body = self.query_one("#pr_body", TextArea).text
            self.prepare_pull_request(base, head, title, body, draft=True)
        elif bid == "wf_pr_create":
            base = str(self.query_one("#pr_base", Select).value or "develop")
            head = str(self.query_one("#pr_head", Select).value or "")
            if base == "__select_target__":
                self.log_out("[red]Bitte zuerst einen Ziel-Branch auswählen.[/]")
                return
            title = self.query_one("#pr_title", Input).value.strip()
            body = self.query_one("#pr_body", TextArea).text
            if not title or not body.strip():
                auto_title, auto_body = build_auto_pr_content(base, head)
                title = title or auto_title
                body = body or auto_body
            self.prepare_pull_request(base, head, title, body)
        elif bid == "wf_pr_list":
            self.refresh_pull_requests(str(self.query_one("#pr_state", Select).value or "open"))
        elif bid == "wf_pr_diagnose":
            self.diagnose_pull_requests()
        elif bid == "wf_gh_auth":
            self.execute_async(["gh", "auth", "status"], timeout=20)
        elif bid in {"wf_pr_open", "wf_pr_checks", "wf_pr_diff", "wf_pr_ready", "wf_pr_merge"}:
            number = self.query_one("#pr_number", Input).value.strip().lstrip("#")
            if number and not number.isdigit():
                self.log_out("[red]Bitte eine numerische PR-Nummer eingeben.[/]")
                return
            if not number:
                self.log_out("[red]Bitte zuerst einen Pull Request auswählen oder eine PR-Nummer eingeben.[/]")
                return
            try:
                repository = self.github_repository or discover_github_repository()
            except (RuntimeError, ValueError) as error:
                self.log_out(f"[red]GitHub-Repository konnte nicht erkannt werden: {redact_github_secrets(str(error))}[/]")
                return
            pr_ref = [number, "--repo", repository]
            if bid == "wf_pr_open":
                self.execute_async(["gh", "pr", "view", number, "--repo", repository, "--web"])
            elif bid == "wf_pr_checks":
                self.execute_async(["gh", "pr", "view", number, "--repo", repository, "--json", "reviewDecision,mergeable,statusCheckRollup"])
            elif bid == "wf_pr_diff":
                self.execute_async(["gh", "pr", "view", number, "--repo", repository, "--json", "files", "--jq", ".files[].path"], timeout=45)
            elif bid == "wf_pr_ready":
                self.execute_async(["gh", "pr", "ready", number, "--repo", repository])
            else:
                self.confirm_and_execute("PR mergen?", ["gh", "pr", "merge", number, "--repo", repository, "--merge"])
        elif bid == "wf_run_action":
            wf = str(self.query_one("#wf_action_name", Select).value or "")
            opts = shlex.split(self.query_one("#wf_action_opts", Input).value.strip() or "")
            if wf:
                self.execute_async(["gh", "workflow", "run", wf] + opts)
        elif bid == "wf_list_runs":
            self.execute_async(["gh", "run", "list", "--limit", "10"])
        elif bid == "wf_watch_run":
            self.execute_async(["gh", "run", "watch"], timeout=120)
        elif bid == "wf_rel_notes":
            tag = self.query_one("#rel_tag", Input).value.strip() or "vNext"
            prev = str(self.query_one("#rel_prev_tag", Select).value or "") or None
            self.query_one("#rel_notes_area", TextArea).load_text(build_local_release_notes(tag, prev))
        elif bid == "wf_rel_create":
            tag = self.query_one("#rel_tag", Input).value.strip()
            asset = self.query_one("#rel_asset", Input).value.strip()
            if tag:
                cmd = ["gh", "release", "create", tag] + ([asset] if asset else []) + ["--generate-notes"]
                self.confirm_and_execute(f"Release {tag} erstellen?", cmd)
        elif bid == "wr_dev":
            env = str(self.query_one("#wrangler_env", Select).value or "default")
            self.execute_async(wrangler_cmd(["dev"] + (["--env", env] if env != "default" else [])))
        elif bid == "wr_deploy":
            env = str(self.query_one("#wrangler_env", Select).value or "default")
            cmd = wrangler_cmd(["deploy"] + (["--env", env] if env != "default" else []))
            self.confirm_and_execute(f"Wrangler Deploy ({env})?", cmd)
        elif bid == "wr_tail":
            env = str(self.query_one("#wrangler_env", Select).value or "default")
            self.execute_async(wrangler_cmd(["tail"] + (["--env", env] if env != "default" else [])))
        elif bid == "neon_status":
            self.execute_async(neon_profile_status_cmd(), timeout=20)
        elif bid == "neon_list_branches":
            pid = self.query_one("#neon_project_id", Input).value.strip() or None
            self.refresh_neon_branches(pid)
        elif bid == "neon_create_branch":
            pid = self.query_one("#neon_project_id", Input).value.strip() or None
            parent = str(self.query_one("#neon_branch", Select).value or "main")
            if parent == "__no_branch__":
                self.log_out("[red]Es ist kein Neon-Parent-Branch ausgewählt. Bitte zuerst die Branches laden und ein gültiges Projekt wählen.[/]")
                return
            new_b = self.query_one("#neon_new_branch", Input).value.strip()
            if not new_b or not re.fullmatch(r"[A-Za-z0-9._-]{1,63}", new_b):
                self.log_out("[red]Bitte einen Branch-Namen aus Buchstaben, Zahlen, Punkt, Unterstrich oder Bindestrich eingeben.[/]")
                return
            args = ["branches", "create", "--parent", parent, "--name", new_b]
            self.confirm_and_execute(f"Neon-Branch {new_b} von {parent} erstellen?", neon_cmd(args, project_id=pid), timeout=60)
        elif bid == "neon_conn_safe":
            if detect_neon_cli() != "neon":
                self.log_out("[red]Sichere Connection-String-Anzeige ist nur mit der aktuellen `neon` CLI verfügbar; Ausgabe wird zum Schutz vor Credentials unterdrückt.[/]")
                return
            pid = self.query_one("#neon_project_id", Input).value.strip() or None
            branch = str(self.query_one("#neon_branch", Select).value or "main")
            args = ["connection-string", branch, "--pooled", "--no-secrets"]
            self.execute_async(neon_cmd(args, project_id=pid))
        elif bid == "neon_inspect":
            label = str(self.query_one("#neon_inspect_kind", Select).value or "Verbindung")
            self.run_neon_query(NEON_INSPECTION_QUERIES[label], label)
        elif bid == "neon_sql_run":
            self.run_neon_query(self.query_one("#neon_sql_input", TextArea).text, "benutzerdefinierte SQL-Abfrage")
        elif bid == "cap_status_refresh":
            self.refresh_capacitor_status()
        elif bid == "cap_web_build":
            self.execute_async(["npm", "run", "build"], timeout=600)
        elif bid == "cap_sync":
            self.execute_async(["npx", "cap", "sync", "android"], timeout=600)
        elif bid == "cap_debug":
            self.build_debug_apk()
        elif bid == "cap_open":
            self.execute_async(["npx", "cap", "open", "android"], timeout=30)
        elif bid == "cap_devices":
            self.execute_async(["adb", "devices", "-l"], timeout=20)
        elif bid == "cap_install":
            apk = PROJECT_ROOT / DEBUG_APK_RELATIVE_PATH
            if not verify_debug_apk(apk):
                self.log_out("[red]Debug-APK nicht gefunden. Bitte zuerst „Debug-APK bauen“ ausführen.[/]")
            else:
                self.execute_async(["adb", "install", "-r", str(apk)], timeout=120)
        elif bid == "cap_open_apk":
            output_dir = PROJECT_ROOT / "android/app/build/outputs/apk/debug"
            if not output_dir.is_dir():
                self.log_out("[red]APK-Ausgabeordner fehlt. Baue zuerst die Debug-APK.[/]")
            else:
                self.execute_async(["xdg-open", str(output_dir)], timeout=20)
        elif bid == "ai_copilot":
            prompt = self.query_one("#ai_prompt", Input).value.strip()
            if prompt:
                self.execute_async(["copilot", "-p", prompt], timeout=120)
        elif bid == "ai_junie":
            prompt = self.query_one("#ai_prompt", Input).value.strip()
            junie_cmd = os.environ.get("JUNIE_CMD", "")
            if junie_cmd:
                self.execute_async(shlex.split(junie_cmd) + ([prompt] if prompt else []), timeout=120)
        elif bid == "btn_run_explorer":
            args = shlex.split(self.query_one("#cmd_args", Input).value.strip() or "")
            self.execute_async([self.selected_tool] + self.selected_subcmd.split() + args)


def main(argv: list[str] | None = None) -> int:
    raw_argv = sys.argv[1:] if argv is None else argv
    args, pr_base, pr_head, exec_tokens = parse_external_argv(raw_argv)

    if exec_tokens:
        return cli_exec(exec_tokens, timeout=args.timeout)
    if args.git_status:
        return cli_git_status()
    if args.git_commit is not None:
        return cli_git_commit(args.git_commit or "Update")
    if args.git_push is not None:
        return cli_git_push(args.git_push or None)
    if args.git_pull is not None:
        return cli_git_pull(args.git_pull or None)
    if pr_base and pr_head:
        return cli_create_pr(pr_base, pr_head, title=args.pr_title, draft=args.draft)
    if args.pr_ready is not None:
        return cli_pr_ready(args.pr_ready or None)
    if args.pr_checks:
        return cli_pr_checks()
    if args.pr_merge is not None:
        return cli_pr_merge(args.pr_merge or None)
    if args.run_workflow:
        opts = shlex.split(args.workflow_opts) if args.workflow_opts else None
        return cli_run_workflow(args.run_workflow, ref=args.ref, opts=opts)
    if args.list_runs is not None:
        return cli_list_runs(limit=args.list_runs)
    if args.watch_run:
        return cli_watch_run(timeout=args.timeout)
    if args.release_notes:
        return cli_release_notes(args.release_notes, prev_tag=args.prev_tag)
    if args.create_release:
        return cli_create_release(args.create_release, prev_tag=args.prev_tag, asset=args.asset)
    if args.wrangler_dev is not None:
        return cli_wrangler_dev(args.wrangler_dev, timeout=args.timeout)
    if args.wrangler_deploy is not None:
        return cli_wrangler_deploy(args.wrangler_deploy)
    if args.wrangler_tail is not None:
        return cli_wrangler_tail(args.wrangler_tail, timeout=args.timeout)
    if args.neon_branches:
        return cli_neon_branches(project_id=args.neon_project)
    if args.neon_create_branch:
        return cli_neon_create_branch(args.neon_create_branch, parent=args.parent, project_id=args.neon_project)
    if args.neon_conn:
        return cli_neon_conn(
            args.neon_conn,
            pooled=args.pooled,
            no_secrets=not args.secrets,
            project_id=args.neon_project,
        )
    if args.copilot:
        return cli_copilot(args.copilot, timeout=args.timeout)
    if args.junie:
        return cli_junie(args.junie, timeout=args.timeout)

    GitGhProTUI().run()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
