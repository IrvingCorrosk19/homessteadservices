#!/usr/bin/env python3
import json
import sqlite3
import subprocess
import time
import urllib.error
import urllib.request

def env(key):
    return subprocess.check_output(["docker", "exec", "homestead_web", "printenv", key], text=True).strip()

def homestead_post(path, payload, extra=None):
    secret = env("N8N_HOMESTEAD_WEBHOOK_SECRET")
    ts = str(int(time.time()))
    headers = {
        "Content-Type": "application/json",
        "X-Homestead-Webhook-Secret": secret,
        "X-Homestead-Timestamp": ts,
        **(extra or {}),
    }
    req = urllib.request.Request(
        "http://127.0.0.1:3091" + path,
        data=json.dumps(payload).encode(),
        method="POST",
        headers=headers,
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return resp.status, json.loads(resp.read().decode() or "{}")
    except urllib.error.HTTPError as exc:
        return exc.code, json.loads(exc.read().decode() or "{}")

FOLIO = "HC-2026-000099"
con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
job = con.execute("SELECT id, telegram_chat_id FROM content_jobs WHERE public_id=?", (FOLIO,)).fetchone()
job_id = job[0]
op = con.execute("SELECT telegram_user_id, telegram_chat_id FROM telegram_operators WHERE is_active=1 LIMIT 1").fetchone()
uid, cid = op
now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
caption = "Cerrajería en Panamá. Escríbenos por WhatsApp al +507 6661-6580 o entra a homestead.lat."
con.execute(
    "UPDATE content_jobs SET telegram_chat_id=?, telegram_user_id=?, selected_caption=?, status='AWAITING_APPROVAL', approved_version=1, live_once=0, updated_at=? WHERE public_id=?",
    (cid, uid, caption, now, FOLIO),
)
con.execute("DELETE FROM content_versions WHERE public_id=?", (FOLIO,))
con.execute(
    """INSERT INTO content_versions (job_id, public_id, version, kind, copy, cta, hashtags, prompt, privacy_note, created_at)
       VALUES (?, ?, 1, 'full', ?, 'WhatsApp', '#HomesteadServices #Panama', 'canary', 'canary media url', ?)""",
    (job_id, FOLIO, caption, now),
)
con.commit()
tg = env("TELEGRAM_WEBHOOK_SECRET")

def callback(data, update_id):
    return homestead_post(
        "/api/internal/content/telegram-update",
        {
            "update_id": update_id,
            "callback_query": {
                "id": str(update_id),
                "from": {"id": int(uid) if str(uid).isdigit() else uid, "is_bot": False, "first_name": "Canary"},
                "message": {"message_id": 20, "chat": {"id": int(cid) if str(cid).lstrip("-").isdigit() else cid, "type": "private"}},
                "data": data,
            },
        },
        extra={"X-Telegram-Bot-Api-Secret-Token": tg},
    )

print("stale", callback(f"cs:{FOLIO}:now:v9", int(time.time()) % 100000000 + 11)[0:2])
time.sleep(1)
print("now", callback(f"cs:{FOLIO}:now:v1", int(time.time()) % 100000000 + 22))
time.sleep(4)
row = con.execute("SELECT status, live_once, last_error FROM content_jobs WHERE public_id=?", (FOLIO,)).fetchone()
print("job_after", row)
pubs = con.execute(
    "SELECT platform, status, dry_run, external_post_id FROM content_publications WHERE public_id=?",
    (FOLIO,),
).fetchall()
print("publications", pubs)
print("SIM_OK")
con.close()
