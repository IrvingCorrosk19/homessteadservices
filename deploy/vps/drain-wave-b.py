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

secret = ENV.get("N8N_HOMESTEAD_WEBHOOK_SECRET") or ""
token = ENV.get("TELEGRAM_BOT_TOKEN") or ""
expected = ENV.get("TELEGRAM_EXPECTED_WEBHOOK_URL") or "https://n8n.autonomousflow.lat/webhook/homestead-content-studio"


def tick():
    raw = json.dumps({"action": "tick"}).encode()
    req = urllib.request.Request("http://127.0.0.1:3091/api/internal/ops/action", data=raw, method="POST")
    req.add_header("Content-Type", "application/json")
    req.add_header("X-Homestead-Timestamp", str(int(time.time())))
    req.add_header("X-Homestead-Webhook-Secret", secret)
    with urllib.request.urlopen(req, timeout=40) as res:
        return json.loads(res.read().decode())


print("TICK1", tick())
time.sleep(1)
print("TICK2", tick())
con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
print("PENDING_OPS", con.execute(
    "SELECT event_type, status, COUNT(*) FROM automation_outbox WHERE event_type LIKE 'lead.%' OR event_type LIKE 'sla.%' OR event_type='daily.brief.ready' GROUP BY 1,2"
).fetchall())
print("CANARY_KEYS")
for row in con.execute(
    "SELECT idempotency_key, status, attempts, substr(last_error,1,60) FROM automation_outbox WHERE idempotency_key LIKE '%HS-B-%' OR idempotency_key LIKE '%HS-2026-000036%' OR idempotency_key LIKE '%HS-2026-006470%' OR event_type='daily.brief.ready'"
):
    print(row)
print("INTEGRITY", con.execute("PRAGMA integrity_check").fetchone()[0])
con.close()

info = urllib.request.urlopen(f"https://api.telegram.org/bot{token}/getWebhookInfo", timeout=20).read().decode()
payload = json.loads(info)
result = payload.get("result") or {}
url = result.get("url") or ""
print("WEBHOOK_MATCH", url == expected)
print("WEBHOOK_HOST", "n8n.autonomousflow.lat" if "n8n.autonomousflow.lat" in url else "OTHER")
print("PENDING_UPDATE_COUNT", result.get("pending_update_count"))
print("LAST_ERROR_PRESENT", bool(result.get("last_error_message")))
print("BOT_OK", payload.get("ok") is True)
