import json
import sqlite3
import time
import urllib.request
from pathlib import Path

ENV = "/opt/apps/homestead/deploy/vps/.env"
DB = "/opt/apps/homestead/data/homestead.sqlite"
BASE = "http://127.0.0.1:3091"
PUBLIC = "HS-2026-000033"


def env_map():
    values = {}
    for line in Path(ENV).read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        values[key.strip()] = val.strip().strip('"')
    return values


def snapshot():
    con = sqlite3.connect(DB)
    outbox = con.execute(
        "SELECT event_id, status, attempts, last_error, next_attempt_at FROM automation_outbox WHERE correlation_id=?",
        (PUBLIC,),
    ).fetchall()
    tg = con.execute(
        "SELECT status FROM service_request_messages WHERE public_id=? AND channel='TELEGRAM'",
        (PUBLIC,),
    ).fetchall()
    con.close()
    return outbox, tg


def tick():
    values = env_map()
    secret = values.get("N8N_HOMESTEAD_WEBHOOK_SECRET") or ""
    ts = str(int(time.time()))
    payload = json.dumps({"source": "wave-a-canary-c-retry"}).encode()
    req = urllib.request.Request(BASE + "/api/internal/content/scheduler-tick", data=payload, method="POST")
    req.add_header("Content-Type", "application/json")
    req.add_header("X-Homestead-Webhook-Secret", secret)
    req.add_header("X-Homestead-Timestamp", ts)
    with urllib.request.urlopen(req, timeout=40) as res:
        return res.status


print("fail_flag", env_map().get("AUTOMATION_N8N_FAIL"))
print("before_wait", snapshot())
print("sleeping 35s for backoff")
time.sleep(35)
print("tick", tick())
time.sleep(3)
outbox, tg = snapshot()
print("after_retry", outbox, tg)
delivered = outbox and outbox[0][1] == "DELIVERED"
once = len([x for x in tg if x[0] == "SENT"]) == 1
print("CANARY_C_RETRY", "PASS" if delivered and once else "FAIL")
