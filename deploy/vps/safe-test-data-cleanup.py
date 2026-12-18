#!/usr/bin/env python3
"""
HOMESTEAD — Safe test-data cleanup (preserve auth/config, delete operational data).

Usage on VPS:
  python3 safe-test-data-cleanup.py --audit
  python3 safe-test-data-cleanup.py --backup
  python3 safe-test-data-cleanup.py --execute --confirm CLEANUP
  python3 safe-test-data-cleanup.py --validate
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

DB_PATH = os.environ.get("HOMESTEAD_DB", "/opt/apps/homestead/data/homestead.sqlite")
DATA_DIR = os.environ.get("HOMESTEAD_DATA", "/opt/apps/homestead/data")
BACKUP_ROOT = os.environ.get("HOMESTEAD_BACKUP_ROOT", "/opt/backups")

# Tables whose rows are preserved (config, auth operators, sequences, engine state).
PRESERVE_TABLES = frozenset(
    {
        "content_settings",
        "telegram_operators",
        "request_counters",
        "content_counters",
        "revenue_quote_counters",
        "revenue_job_counters",
        "automation_engine_state",
        "copilot_metrics",
    }
)

# Delete order: children before parents (logical FK order; SQLite may not enforce).
DELETE_ORDER = [
    "automation_outbox_audit",
    "automation_outbox",
    "autonomous_signal_feedback",
    "autonomous_action_tokens",
    "operational_signals",
    "autonomous_metrics",
    "revenue_operator_pending",
    "copilot_confirmations",
    "copilot_sessions_scoped",
    "copilot_sessions",
    "copilot_usage",
    "copilot_audit",
    "job_feedback_tokens",
    "job_photos",
    "revenue_appointment_notices",
    "revenue_followups",
    "revenue_events",
    "retention_actions",
    "revenue_reviews",
    "revenue_referrals",
    "revenue_maintenance",
    "revenue_jobs",
    "revenue_appointments",
    "revenue_quotes",
    "service_request_messages",
    "concierge_intelligence",
    "concierge_usage",
    "concierge_photos",
    "concierge_events",
    "concierge_messages",
    "marketing_snapshots",
    "marketing_recommendations",
    "marketing_leads",
    "content_publications",
    "content_events",
    "content_assets",
    "content_versions",
    "content_usage",
    "content_jobs",
    "content_telegram_updates",
    "ops_audit",
    "telegram_operator_audit",
    "telegram_operator_metrics",
    "revenue_leads",
    "service_requests",
    "concierge_conversations",
    "revenue_customers",
]

FILE_DIRS = ["photos", "concierge", "jobs", "content"]


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def connect(readonly: bool = False) -> sqlite3.Connection:
    uri = f"file:{DB_PATH}?mode={'ro' if readonly else 'rwc'}"
    return sqlite3.connect(uri, uri=True)


def list_tables(con: sqlite3.Connection) -> list[str]:
    rows = con.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    ).fetchall()
    return [r[0] for r in rows]


def count_rows(con: sqlite3.Connection, table: str) -> int:
    return int(con.execute(f'SELECT COUNT(*) FROM "{table}"').fetchone()[0])


def classify_table(name: str) -> str:
    if name in PRESERVE_TABLES:
        return "PRESERVE"
    if name in DELETE_ORDER:
        return "OPERATIVE_TEST_DATA"
    return "UNCERTAIN"


def audit() -> dict[str, Any]:
    if not os.path.isfile(DB_PATH):
        raise SystemExit(f"Database not found: {DB_PATH}")
    con = connect(readonly=True)
    integrity = con.execute("PRAGMA integrity_check").fetchone()[0]
    tables = list_tables(con)
    rows: dict[str, int] = {}
    plan: list[dict[str, Any]] = []
    for t in tables:
        n = count_rows(con, t)
        rows[t] = n
        action = "PRESERVE" if t in PRESERVE_TABLES else ("DELETE" if t in DELETE_ORDER else "REVIEW")
        plan.append({"table": t, "rows": n, "classification": classify_table(t), "action": action})

    operators = con.execute(
        "SELECT id, display_name, role, is_active, telegram_user_id FROM telegram_operators ORDER BY id"
    ).fetchall()
    content_settings = con.execute("SELECT id, mode, dry_run, paused FROM content_settings").fetchall()
    counters = {}
    for ct in ("request_counters", "content_counters", "revenue_quote_counters", "revenue_job_counters"):
        if ct in tables:
            counters[ct] = con.execute(f"SELECT * FROM {ct}").fetchall()

    file_stats = {}
    for sub in FILE_DIRS:
        p = Path(DATA_DIR) / sub
        if p.is_dir():
            file_stats[sub] = sum(1 for _ in p.rglob("*") if _.is_file())
        else:
            file_stats[sub] = 0

    con.close()
    return {
        "timestamp": utc_now(),
        "database": DB_PATH,
        "integrity": integrity,
        "tables_discovered": len(tables),
        "plan": plan,
        "telegram_operators": [
            {"id": o[0], "display_name": o[1], "role": o[2], "is_active": o[3], "telegram_user_id_masked": str(o[4])[:4] + "***"}
            for o in operators
        ],
        "admin_auth_note": "Admin login uses ADMIN_PASSWORD + ADMIN_SESSION_SECRET in .env (no DB users table).",
        "operators_before": len(operators),
        "content_settings": content_settings,
        "counters": counters,
        "file_stats": file_stats,
    }


def backup() -> dict[str, Any]:
    if not os.path.isfile(DB_PATH):
        raise SystemExit(f"Database not found: {DB_PATH}")
    stamp = datetime.now(timezone.utc).strftime("homestead-cleanup-%Y%m%d-%H%M%S")
    dest_dir = Path(BACKUP_ROOT) / stamp
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest_db = dest_dir / "homestead.sqlite"
    src = sqlite3.connect(DB_PATH)
    dst = sqlite3.connect(str(dest_db))
    with dst:
        src.backup(dst)
    src.close()
    check = sqlite3.connect(str(dest_db))
    integrity = check.execute("PRAGMA integrity_check").fetchone()[0]
    table_count = check.execute(
        "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
    ).fetchone()[0]
    check.close()
    size = dest_db.stat().st_size
    ok = integrity == "ok"
    manifest = {
        "timestamp": utc_now(),
        "database": DB_PATH,
        "backup_path": str(dest_db),
        "backup_dir": str(dest_dir),
        "size_bytes": size,
        "integrity_check": integrity,
        "table_count": table_count,
        "verified": ok,
    }
    (dest_dir / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    if not ok:
        raise SystemExit(f"Backup integrity check failed: {integrity}")
    print(json.dumps(manifest, indent=2))
    return manifest


def collect_photo_paths(con: sqlite3.Connection) -> set[str]:
    paths: set[str] = set()
    # service request photos in photos_json
    for (photos_json,) in con.execute("SELECT photos_json FROM service_requests").fetchall():
        try:
            items = json.loads(photos_json or "[]")
            for item in items:
                stored = item.get("storedAs") or item.get("stored_as")
                if stored:
                    paths.add(str(stored))
        except json.JSONDecodeError:
            pass
    for (stored_as,) in con.execute("SELECT stored_as FROM concierge_photos").fetchall():
        if stored_as:
            paths.add(str(stored_as))
    for (relpath,) in con.execute("SELECT original_relpath FROM job_photos").fetchall():
        if relpath:
            paths.add(str(relpath))
    for (relpath,) in con.execute("SELECT relative_path FROM content_assets").fetchall():
        if relpath:
            paths.add(str(relpath))
    return paths


def delete_file_tree_subdirs() -> tuple[int, list[str]]:
    deleted = 0
    errors: list[str] = []
    for sub in FILE_DIRS:
        root = Path(DATA_DIR) / sub
        if not root.is_dir():
            continue
        for child in root.iterdir():
            try:
                if child.is_dir():
                    shutil.rmtree(child)
                    deleted += 1
                elif child.is_file():
                    child.unlink()
                    deleted += 1
            except OSError as exc:
                errors.append(f"{child}: {exc}")
    return deleted, errors


def execute_cleanup(confirm: str) -> dict[str, Any]:
    if confirm != "CLEANUP":
        raise SystemExit("Refusing execute without --confirm CLEANUP")
    pre = audit()
    manifest = backup()
    con = connect()
    con.execute("BEGIN IMMEDIATE")
    rows_before = {t["table"]: t["rows"] for t in pre["plan"]}
    deleted: dict[str, int] = {}
    try:
        for table in DELETE_ORDER:
            if table not in rows_before:
                continue
            before = rows_before[table]
            if before == 0:
                deleted[table] = 0
                continue
            con.execute(f'DELETE FROM "{table}"')
            after = count_rows(con, table)
            deleted[table] = before - after
            if after != 0:
                raise RuntimeError(f"Table {table} still has {after} rows after DELETE")
        con.commit()
    except Exception:
        con.rollback()
        con.close()
        raise

    file_dirs_removed, file_errors = delete_file_tree_subdirs()
    post = audit()
    con2 = connect(readonly=True)
    orphan_msgs = con2.execute(
        "SELECT COUNT(*) FROM service_request_messages m LEFT JOIN service_requests r ON r.public_id = m.public_id WHERE r.id IS NULL"
    ).fetchone()[0]
    orphan_leads = con2.execute(
        "SELECT COUNT(*) FROM revenue_leads l LEFT JOIN revenue_customers c ON c.id = l.customer_id WHERE c.id IS NULL"
    ).fetchone()[0]
    con2.close()

    result = {
        "timestamp": utc_now(),
        "backup": manifest,
        "rows_before": rows_before,
        "rows_deleted": deleted,
        "rows_after": {t["table"]: t["rows"] for t in post["plan"]},
        "operators_before": pre["operators_before"],
        "operators_after": post["operators_before"],
        "file_dirs_removed": file_dirs_removed,
        "file_errors": file_errors,
        "orphan_check": {"service_request_messages": orphan_msgs, "revenue_leads_without_customer": orphan_leads},
    }
    print(json.dumps(result, indent=2))
    return result


def validate() -> dict[str, Any]:
    post = audit()
    operators_ok = post["operators_before"] >= 1
    empty_operative = all(
        t["rows"] == 0
        for t in post["plan"]
        if t["action"] == "DELETE"
    )
    uncertain = [t for t in post["plan"] if t["action"] == "REVIEW" and t["rows"] > 0]
    return {
        "operators_count": post["operators_before"],
        "operators_ok": operators_ok,
        "operative_tables_empty": empty_operative,
        "uncertain_with_rows": uncertain,
        "integrity": post["integrity"],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="HOMESTEAD safe test-data cleanup")
    parser.add_argument("--audit", action="store_true")
    parser.add_argument("--backup", action="store_true")
    parser.add_argument("--execute", action="store_true")
    parser.add_argument("--validate", action="store_true")
    parser.add_argument("--confirm", default="")
    args = parser.parse_args()

    if args.audit:
        print(json.dumps(audit(), indent=2))
        return
    if args.backup:
        backup()
        return
    if args.execute:
        execute_cleanup(args.confirm)
        return
    if args.validate:
        print(json.dumps(validate(), indent=2))
        return
    parser.print_help()
    sys.exit(1)


if __name__ == "__main__":
    main()
