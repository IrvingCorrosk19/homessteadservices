#!/usr/bin/env python3
"""Finish processing remaining recovered proposals. Does not publish. Does not print secrets."""
import json
import sqlite3
import time
import urllib.request
from pathlib import Path

con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
pending = [
    row[0]
    for row in con.execute(
        """
        SELECT public_id FROM content_jobs
        WHERE photo_batch_id = 'HB-2026-000001'
          AND status IN ('RECEIVING','PROCESSING','FAILED')
        ORDER BY public_id
        """
    )
]
print("pending", ",".join(pending) or "none")
if not pending:
    raise SystemExit(0)

con.execute(
    "UPDATE content_jobs SET process_lock_until = NULL, status = 'RECEIVING', last_error = NULL WHERE public_id IN (%s)"
    % ",".join("?" * len(pending)),
    pending,
)
con.commit()

secret = ""
telegram_secret = ""
for line in Path("/opt/apps/homestead/deploy/vps/.env").read_text(encoding="utf-8", errors="replace").splitlines():
    if line.startswith("N8N_HOMESTEAD_WEBHOOK_SECRET="):
        secret = line.split("=", 1)[1].strip().strip('"').strip("'")
    if line.startswith("TELEGRAM_WEBHOOK_SECRET="):
        telegram_secret = line.split("=", 1)[1].strip().strip('"').strip("'")
if not secret:
    raise SystemExit("missing_internal_secret")

chat_id, user_id = con.execute(
    "SELECT telegram_chat_id, telegram_user_id FROM content_jobs WHERE public_id = 'HC-2026-000029'"
).fetchone()

base = 1800000000 + int(time.time()) % 100000
for index, public_id in enumerate(pending):
    ts = str(int(time.time()))
    payload = {
        "update_id": base + index,
        "callback_query": {
            "id": f"recover{index}",
            "from": {"id": int(user_id), "first_name": "Homestead"},
            "message": {"chat": {"id": int(chat_id), "type": "private"}, "message_id": 1},
            "data": f"cs:{public_id}:process",
        },
    }
    body = json.dumps(payload).encode()
    req = urllib.request.Request(
        "http://127.0.0.1:3091/api/internal/content/telegram-update",
        data=body,
        headers={
            "Content-Type": "application/json",
            "x-homestead-webhook-secret": secret,
            "x-homestead-timestamp": ts,
            "x-telegram-bot-api-secret-token": telegram_secret,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as response:
        result = json.loads(response.read().decode())
    print("queued", public_id, "ok", result.get("ok"))
    time.sleep(2)

print("queued_all")
