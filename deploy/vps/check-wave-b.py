#!/usr/bin/env python3
import json
import sqlite3
import time
import urllib.request
from pathlib import Path

DB = "/opt/apps/homestead/data/homestead.sqlite"
ENV = "/opt/apps/homestead/deploy/vps/.env"
BASE = "http://127.0.0.1:3091"

values = {}
for line in Path(ENV).read_text(encoding="utf-8").splitlines():
    if not line or line.startswith("#") or "=" not in line:
        continue
    key, val = line.split("=", 1)
    values[key.strip()] = val.strip().strip('"')

con = sqlite3.connect(DB)
print("SQLITE_INTEGRITY", con.execute("PRAGMA integrity_check").fetchone()[0])
cols_req = [r[1] for r in con.execute("PRAGMA table_info(service_requests)")]
cols_lead = [r[1] for r in con.execute("PRAGMA table_info(revenue_leads)")]
print("HAS_SLA_COL", "sla_first_alerted_at" in cols_req)
print("HAS_RESCUE_COL", "rescue_alerted_at" in cols_lead)
print("HAS_OPS_AUDIT", bool(con.execute("SELECT name FROM sqlite_master WHERE name='ops_audit'").fetchone()))
print("REQUESTS", con.execute("SELECT COUNT(*) FROM service_requests").fetchone()[0])
print("APPOINTMENTS", con.execute("SELECT COUNT(*) FROM revenue_appointments").fetchone()[0])
con.close()

secret = values.get("N8N_HOMESTEAD_WEBHOOK_SECRET") or ""
req = urllib.request.Request(BASE + "/api/internal/ops/summary", method="GET")
req.add_header("X-Homestead-Timestamp", str(int(time.time())))
req.add_header("X-Homestead-Webhook-Secret", secret)
with urllib.request.urlopen(req, timeout=20) as res:
    data = json.loads(res.read().decode())
print("SUMMARY_OK", data.get("ok"))
print("SUMMARY", json.dumps(data.get("summary") or {}, sort_keys=True))
print("FRESHNESS", json.dumps(data.get("freshness") or {}, default=str)[:300])
