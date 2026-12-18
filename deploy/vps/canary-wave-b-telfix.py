#!/usr/bin/env python3
import json
import sqlite3
import time
import urllib.request
from pathlib import Path

ENV = {}
for line in Path("/opt/apps/homestead/deploy/vps/.env").read_text().splitlines():
    if "=" in line and not line.lstrip().startswith("#"):
        k, v = line.split("=", 1)
        ENV[k.strip()] = v.strip().strip('"')
secret = ENV["N8N_HOMESTEAD_WEBHOOK_SECRET"]
DB = "/opt/apps/homestead/data/homestead.sqlite"


def post(path, payload):
    raw = json.dumps(payload).encode()
    req = urllib.request.Request("http://127.0.0.1:3091" + path, data=raw, method="POST")
    req.add_header("Content-Type", "application/json")
    req.add_header("X-Homestead-Timestamp", str(int(time.time())))
    req.add_header("X-Homestead-Webhook-Secret", secret)
    with urllib.request.urlopen(req, timeout=40) as res:
        return json.loads(res.read().decode())


con = sqlite3.connect(DB)
n = con.execute(
    "UPDATE automation_outbox SET status='SKIPPED', last_error='stale_tel_payload_suppressed', updated_at=? WHERE status='PENDING' AND last_error='telegram_zero'",
    (time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),),
).rowcount
con.commit()
print("SKIPPED_STALE", n)
con.close()

iso = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(time.time() - 20 * 60))
pid = f"HS-2026-{int(time.time()) % 100000:06d}"
con = sqlite3.connect(DB)
con.execute(
    "INSERT INTO service_requests (public_id, created_at, updated_at, name, phone, email, property, service, message, photos_json, status) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    (pid, iso, iso, "Canario TelFix", "60001111", "servicios@homestead.lat", "apartment", "ac", "WAVE-B-TEST el aire bota agua y no enfria", "[]", "NEW"),
)
cust = con.execute("SELECT id FROM revenue_customers WHERE phone LIKE '%60001111%' LIMIT 1").fetchone()
if cust:
    con.execute(
        """INSERT INTO revenue_leads (
            lead_id, customer_id, created_at, updated_at, source, service_category, problem_summary,
            general_location, temperature, lead_score, pipeline_stage, next_action, next_follow_up_at,
            is_test, dry_run, phone_normalized, lead_created_at, conversation_id
        ) VALUES (?,?,?,?, 'CHAT', 'ac', 'el aire bota agua y no enfria en Bella Vista',
            'Bella Vista', 'HOT', 90, 'NEW', 'CALL_NOW', ?, 1, 0, '60001111', ?, '')""",
        (pid, cust[0], iso, iso, iso, iso),
    )
con.commit()
con.close()
print("CREATED", pid)
time.sleep(0.4)
print("TICK", post("/api/internal/ops/action", {"action": "tick"}))
con = sqlite3.connect(DB)
print("SLA", con.execute("SELECT idempotency_key, status, attempts, substr(last_error,1,50) FROM automation_outbox WHERE idempotency_key=?", (f"sla.first:{pid}",)).fetchone())
print("RESCUE", con.execute("SELECT idempotency_key, status, attempts, substr(last_error,1,50) FROM automation_outbox WHERE idempotency_key LIKE ?", (f"lead.rescue_eligible:{pid}:%",)).fetchone())
print("INTEGRITY", con.execute("PRAGMA integrity_check").fetchone()[0])
con.close()
