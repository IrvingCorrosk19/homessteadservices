#!/usr/bin/env python3
import json
import sqlite3

DB = "/app/data/homestead.sqlite"
PID = "HS-2026-000026"

conn = sqlite3.connect(DB)
conn.row_factory = sqlite3.Row

req = conn.execute(
    "SELECT public_id, service, message, facts_json, created_at FROM service_requests WHERE public_id=?",
    (PID,),
).fetchone()
print("REQUEST", json.dumps(dict(req) if req else None, ensure_ascii=False))

lead = conn.execute(
    "SELECT lead_id, service_category, problem_summary, conversation_id FROM revenue_leads WHERE lead_id=?",
    (PID,),
).fetchone()
print("LEAD", json.dumps(dict(lead) if lead else None, ensure_ascii=False))

appts = conn.execute(
    "SELECT appointment_id, lead_id, service, date, start_time, status, notes FROM revenue_appointments WHERE lead_id=?",
    (PID,),
).fetchall()
print("APPTS", json.dumps([dict(r) for r in appts], ensure_ascii=False))

outbox = conn.execute(
    "SELECT id, event_type, substr(payload_json,1,1200) as payload FROM automation_outbox WHERE payload_json LIKE ? ORDER BY id DESC LIMIT 2",
    (f"%{PID}%",),
).fetchall()
print("OUTBOX", json.dumps([dict(r) for r in outbox], ensure_ascii=False))

if lead and lead["conversation_id"]:
    conv = conn.execute(
        "SELECT conversation_id, lead_public_id, substr(state_json,1,1500) as state FROM concierge_conversations WHERE conversation_id=?",
        (lead["conversation_id"],),
    ).fetchone()
    print("CONV", json.dumps(dict(conv) if conv else None, ensure_ascii=False))
