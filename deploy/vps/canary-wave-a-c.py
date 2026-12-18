#!/usr/bin/env python3
"""Canary C: simulate n8n down for dispatcher only, persist request, restore, deliver once."""
import json
import sqlite3
import time
import urllib.request
from pathlib import Path

ENV = "/opt/apps/homestead/deploy/vps/.env"
DB = "/opt/apps/homestead/data/homestead.sqlite"
BASE = "http://127.0.0.1:3091"
COMPOSE = "/opt/apps/homestead/deploy/vps"
MARKER = "WAVE-A-TEST CANARY C"


def set_fail(value: str):
    path = Path(ENV)
    lines = path.read_text(encoding="utf-8").splitlines()
    found = False
    out = []
    for line in lines:
        if line.startswith("AUTOMATION_N8N_FAIL="):
            out.append(f"AUTOMATION_N8N_FAIL={value}")
            found = True
        else:
            out.append(line)
    if not found:
        out.append(f"AUTOMATION_N8N_FAIL={value}")
    path.write_text("\n".join(out) + "\n", encoding="utf-8")


def recreate():
    import subprocess
    subprocess.check_call(
        ["docker", "compose", "--project-name", "homestead", "up", "-d", "--force-recreate", "--no-deps", "homestead_web"],
        cwd=COMPOSE,
    )
    for _ in range(30):
        try:
            urllib.request.urlopen(BASE + "/", timeout=5)
            return
        except Exception:
            time.sleep(1)
    raise SystemExit("homestead_web did not come back")


def multipart(fields):
    boundary = "----HomesteadWaveAC"
    chunks = []
    for key, value in fields.items():
        chunks.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"{key}\"\r\n\r\n{value}\r\n")
    body = ("".join(chunks) + f"--{boundary}--\r\n").encode()
    return body, f"multipart/form-data; boundary={boundary}"


def post_form():
    body, ctype = multipart(
        {
            "name": "Canario Wave A C",
            "phone": "60001111",
            "email": "servicios@homestead.lat",
            "property": "apartment",
            "service": "ac",
            "message": f"{MARKER} n8n down simulation. No es un cliente real.",
        }
    )
    req = urllib.request.Request(BASE + "/api/contact", data=body, method="POST")
    req.add_header("Content-Type", ctype)
    with urllib.request.urlopen(req, timeout=40) as res:
        return res.status, json.loads(res.read().decode())


def snapshot(public_id):
    con = sqlite3.connect(DB)
    outbox = con.execute(
        "SELECT event_id, status, attempts, last_error FROM automation_outbox WHERE correlation_id=?",
        (public_id,),
    ).fetchall()
    row = con.execute("SELECT public_id FROM service_requests WHERE public_id=?", (public_id,)).fetchone()
    tg = con.execute(
        "SELECT status FROM service_request_messages WHERE public_id=? AND channel='TELEGRAM'",
        (public_id,),
    ).fetchall()
    con.close()
    return row, outbox, tg


def drain_via_scheduler():
    values = {}
    for line in Path(ENV).read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        values[key.strip()] = val.strip().strip('"')
    secret = values.get("N8N_HOMESTEAD_WEBHOOK_SECRET") or ""
    ts = str(int(time.time()))
    payload = json.dumps({"source": "wave-a-canary-c"}).encode()
    req = urllib.request.Request(BASE + "/api/internal/content/scheduler-tick", data=payload, method="POST")
    req.add_header("Content-Type", "application/json")
    req.add_header("X-Homestead-Webhook-Secret", secret)
    req.add_header("X-Homestead-Timestamp", ts)
    with urllib.request.urlopen(req, timeout=40) as res:
        return res.status, json.loads(res.read().decode())


def main():
    print("=== CANARY C N8N FAIL ===")
    set_fail("true")
    recreate()
    http, payload = post_form()
    public_id = payload.get("requestId")
    print("FAIL_MODE HTTP", http, "ID", public_id)
    time.sleep(2)
    row, outbox, tg = snapshot(public_id)
    print("WHILE_DOWN", row, outbox, tg)
    down_ok = http == 200 and row and outbox and outbox[0][1] in ("PENDING", "PROCESSING") and not tg
    print("DOWN_PERSIST", "PASS" if down_ok else "FAIL")
    set_fail("false")
    recreate()
    tick_status, tick_body = drain_via_scheduler()
    print("TICK", tick_status, {k: tick_body.get(k) for k in ("ok", "reminders", "appointments") if isinstance(tick_body, dict)})
    time.sleep(3)
    row2, outbox2, tg2 = snapshot(public_id)
    print("AFTER_RESTORE", row2, outbox2, tg2)
    delivered = outbox2 and outbox2[0][1] == "DELIVERED"
    once = len([x for x in tg2 if x[0] == "SENT"]) == 1
    print("CANARY_C", "PASS" if down_ok and delivered and once else "FAIL", public_id)


if __name__ == "__main__":
    main()
