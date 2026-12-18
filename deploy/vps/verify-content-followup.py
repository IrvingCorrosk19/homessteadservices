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
    body = json.dumps(payload).encode()
    headers = {
        "Content-Type": "application/json",
        "X-Homestead-Webhook-Secret": secret,
        "X-Homestead-Timestamp": ts,
    }
    if extra:
        headers.update(extra)
    req = urllib.request.Request("http://127.0.0.1:3091" + path, data=body, method="POST", headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return resp.status, json.loads(resp.read().decode() or "{}")
    except urllib.error.HTTPError as exc:
        return exc.code, json.loads(exc.read().decode() or "{}")

con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
row = con.execute(
    "SELECT public_id, status, last_error, content_type, live_once, approved_version FROM content_jobs WHERE public_id='HC-2026-000018'"
).fetchone()
print("job", row[0], row[1], "live_once", row[4], "approved_version", row[5])
err = (row[2] or "")[:180]
err = err.replace(env("OPENAI_API_KEY") if False else "", "")
print("last_error", err)

print("meta_raw_ids")
st, body = homestead_post("/api/internal/content/meta-status", {"event": "meta.inspect"})
meta = body.get("meta") or {}
print("tokenConfigured", meta.get("tokenConfigured"))
print("facebookPageId", meta.get("facebookPageId"))
print("instagramAccountId", meta.get("instagramAccountId"))
print("facebookPageSource", meta.get("facebookPageSource"))
print("graphVersion", meta.get("graphVersion"))
print("page", meta.get("page"))
print("instagram", meta.get("instagram"))

print("=== logs ===")
logs = subprocess.check_output(["docker", "logs", "homestead_web", "--since", "15m"], text=True, stderr=subprocess.STDOUT)
for needle in ("ContentProcessingFailed", "ImageGeneration", "PreviewSent", "ContentTelegram", "ContentMediaServed", "MetaPage"):
    hits = [ln for ln in logs.splitlines() if needle in ln]
    print(needle, len(hits))
    if hits:
        print(" ", hits[-1][:220])

print("=== live_once emergency ===")
con.execute("UPDATE content_jobs SET live_once=1 WHERE public_id='HC-2026-000099'")
con.commit()
print("before", con.execute("SELECT live_once FROM content_jobs WHERE public_id='HC-2026-000099'").fetchone()[0])

op = con.execute(
    "SELECT telegram_user_id, telegram_chat_id FROM telegram_operators WHERE is_active=1 AND role='OWNER' LIMIT 1"
).fetchone()
if not op:
    op = con.execute(
        "SELECT telegram_user_id, telegram_chat_id FROM telegram_operators WHERE is_active=1 LIMIT 1"
    ).fetchone()
uid, cid = op
tg = env("TELEGRAM_WEBHOOK_SECRET")
for text in ("/pausa", "/reanudar"):
    st, body = homestead_post(
        "/api/internal/content/telegram-update",
        {
            "update_id": int(time.time() * 1000) % 1000000000,
            "message": {
                "message_id": 9,
                "from": {"id": int(uid) if str(uid).isdigit() else uid, "is_bot": False, "first_name": "Canary"},
                "chat": {"id": int(cid) if str(cid).lstrip("-").isdigit() else cid, "type": "private"},
                "date": int(time.time()),
                "text": text,
            },
        },
        extra={"X-Telegram-Bot-Api-Secret-Token": tg},
    )
    print(text, "http", st, "ok", body.get("ok"))
    time.sleep(1)
    if text == "/pausa":
        paused = con.execute("SELECT paused FROM content_settings WHERE id=1").fetchone()[0]
        live = con.execute("SELECT live_once FROM content_jobs WHERE public_id='HC-2026-000099'").fetchone()[0]
        print("paused_after", paused, "live_once_after_pause", live)

paused = con.execute("SELECT paused FROM content_settings WHERE id=1").fetchone()[0]
print("paused_final", paused)
con.close()
print("FOLLOWUP_OK")
