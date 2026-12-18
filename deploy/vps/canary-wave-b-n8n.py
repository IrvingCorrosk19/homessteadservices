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
print("N8N_FAIL_FLAG", ENV.get("AUTOMATION_N8N_FAIL"))


def post(payload):
    raw = json.dumps(payload).encode()
    req = urllib.request.Request("http://127.0.0.1:3091/api/internal/ops/action", data=raw, method="POST")
    req.add_header("Content-Type", "application/json")
    req.add_header("X-Homestead-Timestamp", str(int(time.time())))
    req.add_header("X-Homestead-Webhook-Secret", secret)
    with urllib.request.urlopen(req, timeout=40) as res:
        return json.loads(res.read().decode())


pid = Path("/tmp/wave-b-n8n-pid").read_text().strip()
print("PID", pid)
print("TICK", post({"action": "tick"}))
con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
row = con.execute(
    "SELECT status, attempts, substr(last_error,1,40) FROM automation_outbox WHERE idempotency_key=?",
    (f"sla.first:{pid}",),
).fetchone()
print("OUTBOX", row)
n = con.execute("SELECT COUNT(*) FROM automation_outbox WHERE idempotency_key=?", (f"sla.first:{pid}",)).fetchone()[0]
print("COUNT", n)
con.close()
