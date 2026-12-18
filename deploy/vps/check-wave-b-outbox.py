#!/usr/bin/env python3
import sqlite3
from pathlib import Path

con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
print("INTEGRITY", con.execute("PRAGMA integrity_check").fetchone()[0])
rows = con.execute(
    """SELECT event_type, status, attempts, substr(last_error,1,80), idempotency_key
       FROM automation_outbox
       WHERE event_type IN ('lead.rescue_eligible','sla.first_response','sla.escalation','daily.brief.ready')
       ORDER BY created_at DESC LIMIT 20"""
).fetchall()
for row in rows:
    print("OUTBOX", row[0], row[1], "att", row[2], "err", row[3] or "-", "key", row[4][:80])
print("EVENTS", con.execute(
    "SELECT event, COUNT(*) FROM revenue_events WHERE event LIKE 'LEAD_RESCUE%' OR event LIKE 'SLA_%' GROUP BY event"
).fetchall())
print("AUDIT", con.execute("SELECT action, COUNT(*) FROM ops_audit GROUP BY action").fetchall())
print("WEBHOOK_HINT done")
con.close()
