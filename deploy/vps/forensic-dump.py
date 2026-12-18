#!/usr/bin/env python3
"""Read-only dump of audit lead HS-2026-000027. No app changes."""
import json
import sqlite3

DB = "/opt/apps/homestead/data/homestead.sqlite"
FOLIO = "HS-2026-000027"


def mask_phone(value):
    raw = str(value or "")
    if len(raw) < 4:
        return "***"
    return raw[:3] + "***" + raw[-2:]


def mask_email(value):
    raw = str(value or "")
    if "@" not in raw:
        return ""
    user, host = raw.split("@", 1)
    return (user[:2] + "***@" + host) if user else "***@" + host


conn = sqlite3.connect(DB)
conn.row_factory = sqlite3.Row

print("=== TABLES ===")
tables = [r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")]
print(tables)
counts = {}
for name in tables:
    try:
        counts[name] = conn.execute(f"SELECT COUNT(*) FROM {name}").fetchone()[0]
    except Exception as exc:
        counts[name] = str(exc)
print("COUNTS", json.dumps(counts))

print("=== PRAGMA service_requests ===")
print([r[1] for r in conn.execute("PRAGMA table_info(service_requests)")])
print("=== PRAGMA revenue_leads ===")
print([r[1] for r in conn.execute("PRAGMA table_info(revenue_leads)")])
print("=== PRAGMA revenue_appointments ===")
print([r[1] for r in conn.execute("PRAGMA table_info(revenue_appointments)")])
print("=== PRAGMA concierge_conversations ===")
print([r[1] for r in conn.execute("PRAGMA table_info(concierge_conversations)")])

print("=== INDEXES (relevant) ===")
idx = conn.execute(
    "SELECT name, tbl_name, sql FROM sqlite_master WHERE type='index' AND tbl_name IN ('service_requests','revenue_leads','revenue_appointments','concierge_messages','revenue_customers') ORDER BY tbl_name, name"
).fetchall()
print([{"name": r["name"], "table": r["tbl_name"]} for r in idx])

print("=== APPOINTMENTS ===")
appts = conn.execute("SELECT appointment_id, lead_id, date, start_time, status FROM revenue_appointments").fetchall()
print("APPOINTMENT_ROWS", [dict(r) for r in appts], "COUNT", len(appts))

print("=== FOLIO", FOLIO, "===")
req = conn.execute(
    "SELECT public_id, created_at, status, property, service, substr(message,1,400) msg, length(name) name_len, email FROM service_requests WHERE public_id=?",
    (FOLIO,),
).fetchone()
if req:
    d = dict(req)
    d["email"] = mask_email(d.get("email"))
    print("SERVICE_REQUEST", d)
else:
    print("SERVICE_REQUEST MISSING")

lead = conn.execute(
    """SELECT lead_id, source, service_category, pipeline_stage, preferred_date, preferred_time_window,
              is_test, dry_run, conversation_id != '' has_conv, substr(problem_summary,1,200) problem,
              substr(general_location,1,80) location
       FROM revenue_leads WHERE lead_id=?""",
    (FOLIO,),
).fetchone()
print("LEAD", dict(lead) if lead else None)

conv = conn.execute(
    """SELECT id, lead_public_id, dry_run, substr(summary,1,240) summary, substr(state_json,1,500) state
       FROM concierge_conversations WHERE lead_public_id=?""",
    (FOLIO,),
).fetchone()
print("CONVERSATION", dict(conv) if conv else None)

marker = conn.execute(
    "SELECT conversation_id FROM concierge_messages WHERE body LIKE '%AUDIT-CHATBOT-TEST%' ORDER BY id DESC LIMIT 1"
).fetchone()
print("MARKER_IN_MESSAGES", dict(marker) if marker else None)

print("=== PREFERENCE LEADS (sanitized) ===")
prefs = conn.execute(
    """SELECT lead_id, source, preferred_date, preferred_time_window, is_test
       FROM revenue_leads
       WHERE preferred_date != '' OR preferred_time_window != ''
       ORDER BY updated_at DESC LIMIT 12"""
).fetchall()
print([dict(r) for r in prefs])

print("=== RECENT REQUESTS (no PII) ===")
recent = conn.execute(
    "SELECT public_id, service, substr(message,1,90) msg, created_at FROM service_requests ORDER BY id DESC LIMIT 6"
).fetchall()
print([dict(r) for r in recent])

print("=== USAGE ===")
usage = conn.execute(
    "SELECT COALESCE(SUM(prompt_tokens),0), COALESCE(SUM(completion_tokens),0), COUNT(*) FROM concierge_usage"
).fetchone()
print({"prompt": usage[0], "completion": usage[1], "rows": usage[2]})

print("=== TELEGRAM FLAG ===")
cols = [r[1] for r in conn.execute("PRAGMA table_info(service_requests)")]
if "telegram_notified_at" in cols:
    row = conn.execute("SELECT telegram_notified_at FROM service_requests WHERE public_id=?", (FOLIO,)).fetchone()
    print("telegram_notified_at", bool(row and row[0]))
else:
    print("no telegram_notified_at column", cols)

conn.close()
