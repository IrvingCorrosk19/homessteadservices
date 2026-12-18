#!/usr/bin/env python3
"""Delete solicitudes (HS) and oportunidades from VPS DB — preserve auth/config."""
from __future__ import annotations

import json
import os
import sqlite3
from datetime import datetime, timezone

DB = os.environ.get("HOMESTEAD_DB", "/opt/apps/homestead/data/homestead.sqlite")
BACKUP_ROOT = os.environ.get("HOMESTEAD_BACKUP_ROOT", "/opt/backups")


def backup() -> str:
    stamp = datetime.now(timezone.utc).strftime("homestead-solicitudes-opps-%Y%m%d-%H%M%S")
    dest_dir = os.path.join(BACKUP_ROOT, stamp)
    os.makedirs(dest_dir, exist_ok=True)
    dest = os.path.join(dest_dir, "homestead.sqlite")
    src = sqlite3.connect(DB)
    dst = sqlite3.connect(dest)
    with dst:
        src.backup(dst)
    src.close()
    check = sqlite3.connect(dest)
    ok = check.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    check.close()
    if not ok:
        raise SystemExit("backup integrity failed")
    return dest


def counts(con: sqlite3.Connection) -> dict[str, int]:
    tables = [
        "service_requests",
        "service_request_messages",
        "revenue_leads",
        "revenue_followups",
        "revenue_maintenance",
        "revenue_customers",
        "revenue_appointments",
        "revenue_jobs",
        "revenue_events",
        "revenue_appointment_notices",
        "revenue_operator_pending",
        "revenue_quotes",
        "revenue_reviews",
        "revenue_referrals",
        "retention_actions",
        "automation_outbox",
        "marketing_leads",
        "concierge_conversations",
        "concierge_messages",
        "telegram_operators",
    ]
    out: dict[str, int] = {}
    for t in tables:
        try:
            out[t] = int(con.execute(f'SELECT COUNT(*) FROM "{t}"').fetchone()[0])
        except sqlite3.OperationalError:
            out[t] = -1
    return out


DELETE_ORDER = [
    "automation_outbox_audit",
    "automation_outbox",
    "revenue_operator_pending",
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
    "marketing_leads",
    "revenue_leads",
    "service_requests",
    "revenue_customers",
]


def main() -> None:
    if not os.path.isfile(DB):
        raise SystemExit(f"DB not found: {DB}")

    before = counts(sqlite3.connect(DB))
    backup_path = backup()

    con = sqlite3.connect(DB)
    con.execute("BEGIN IMMEDIATE")
    deleted: dict[str, int] = {}
    try:
        for table in DELETE_ORDER:
            try:
                n = int(con.execute(f'SELECT COUNT(*) FROM "{table}"').fetchone()[0])
            except sqlite3.OperationalError:
                continue
            if n:
                con.execute(f'DELETE FROM "{table}"')
            deleted[table] = n
        con.commit()
    except Exception:
        con.rollback()
        raise
    finally:
        con.close()

    after = counts(sqlite3.connect(DB))
    result = {
        "backup": backup_path,
        "before": before,
        "deleted": deleted,
        "after": after,
        "operators_preserved": after.get("telegram_operators"),
        "integrity": sqlite3.connect(DB).execute("PRAGMA integrity_check").fetchone()[0],
    }
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
