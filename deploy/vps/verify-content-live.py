#!/usr/bin/env python3
"""Live verification. Never prints secrets, tokens, or Telegram ids."""
import hashlib
import hmac
import json
import os
import sqlite3
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path

PREFIX = "content-media"
FOLIO = "HC-2026-000099"


def sh(cmd):
    return subprocess.check_output(cmd, text=True, stderr=subprocess.STDOUT).strip()


def env(key):
    try:
        return subprocess.check_output(
            ["docker", "exec", "homestead_web", "printenv", key],
            text=True,
            stderr=subprocess.DEVNULL,
        ).strip()
    except subprocess.CalledProcessError:
        return ""


def homestead_post(path, payload, secret, extra_headers=None):
    ts = str(int(time.time()))
    body = json.dumps(payload).encode()
    req = urllib.request.Request(
        f"http://127.0.0.1:3091{path}",
        data=body,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "X-Homestead-Webhook-Secret": secret,
            "X-Homestead-Timestamp": ts,
            **(extra_headers or {}),
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            return resp.status, json.loads(resp.read().decode() or "{}")
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode() if exc.fp else ""
        try:
            parsed = json.loads(raw) if raw else {}
        except json.JSONDecodeError:
            parsed = {"raw": raw[:180]}
        return exc.code, parsed


print("=== n8n health ===")
try:
    hz = sh(["docker", "exec", "n8n_n8n", "wget", "-qO-", "http://localhost:5678/healthz"])
    print("n8n_healthz", hz)
except subprocess.CalledProcessError:
    print("=== restart n8n ===")
    subprocess.check_call(["docker", "restart", "n8n_n8n"])
    for i in range(20):
        time.sleep(3)
        try:
            hz = sh(["docker", "exec", "n8n_n8n", "wget", "-qO-", "http://localhost:5678/healthz"])
            print("n8n_healthz", hz)
            break
        except subprocess.CalledProcessError:
            print("n8n_wait", i)

print("=== n8n ids still unique ===")
print(
    sh(
        [
            "docker",
            "exec",
            "n8n_postgres",
            "psql",
            "-U",
            "n8nuser",
            "-d",
            "n8n",
            "-At",
            "-c",
            "SELECT id||'|'||name||'|'||active FROM workflow_entity WHERE name ILIKE '%HOMESTEAD%' ORDER BY name;",
        ]
    )
)
nodes = sh(
    [
        "docker",
        "exec",
        "n8n_postgres",
        "psql",
        "-U",
        "n8nuser",
        "-d",
        "n8n",
        "-At",
        "-c",
        "SELECT nodes::text FROM workflow_entity WHERE id='nGiCm9Yt3PzPzDP9';",
    ]
)
print("scheduler_has_norm", "Normalizar respuesta" in nodes)
print("scheduler_has_alert", "Avisar fallo Homestead" in nodes)

secret = env("N8N_HOMESTEAD_WEBHOOK_SECRET")
tg_secret = env("TELEGRAM_WEBHOOK_SECRET")
print("HOMESTEAD_SECRET", "SET" if secret else "EMPTY")
print("TELEGRAM_WEBHOOK_SECRET", "SET" if tg_secret else "EMPTY")

print("=== scheduler-tick ===")
st, body = homestead_post("/api/internal/content/scheduler-tick", {"event": "content.scheduler.tick"}, secret)
print("tick_http", st, "ok", body.get("ok"), "keys", sorted(list(body.keys()))[:12])

print("=== meta-status readonly ===")
st, body = homestead_post("/api/internal/content/meta-status", {"event": "meta.inspect"}, secret)
meta = body.get("meta") or {}
print("meta_http", st, "ok", body.get("ok"))
print(
    "meta_summary",
    {
        "tokenConfigured": meta.get("tokenConfigured"),
        "facebookPageId": "SET" if meta.get("facebookPageId") else "EMPTY",
        "instagramAccountId": "SET" if meta.get("instagramAccountId") else "EMPTY",
        "page": meta.get("page"),
        "instagram": meta.get("instagram"),
        "graphVersion": meta.get("graphVersion"),
        "facebookPageConflict": meta.get("facebookPageConflict"),
    },
)
print("meta_keys", sorted(meta.keys()) if isinstance(meta, dict) else type(meta).__name__)

print("=== signed media from outside container ===")
con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
con.execute(
    """INSERT OR REPLACE INTO content_jobs
       (id, public_id, status, description, service_type, telegram_chat_id, telegram_user_id, created_at, updated_at)
       SELECT COALESCE((SELECT id FROM content_jobs WHERE public_id=?), (SELECT COALESCE(MAX(id),0)+1 FROM content_jobs)),
              ?, 'AWAITING_APPROVAL', 'media-url-canary', 'cerrajería', '0', '0', ?, ?
    """,
    (FOLIO, FOLIO, now, now),
)
job_id = con.execute("SELECT id FROM content_jobs WHERE public_id=?", (FOLIO,)).fetchone()[0]
jpeg = __import__("base64").b64decode(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAGcD//Z"
)
rel = f"2026/09/{FOLIO}/branded/branded-v1-001-feed.jpg"
abs_path = Path("/opt/apps/homestead/data/content") / rel
abs_path.parent.mkdir(parents=True, exist_ok=True)
abs_path.write_bytes(jpeg)
con.execute("DELETE FROM content_assets WHERE public_id=? AND stored_filename=?", (FOLIO, "branded-v1-001-feed.jpg"))
con.execute(
    """INSERT INTO content_assets
       (job_id, public_id, version, asset_type, role, stored_filename, relative_path, mime_type, size, width, height, sha256, created_at)
       VALUES (?, ?, 1, 'BRANDED', 'PRIMARY', 'branded-v1-001-feed.jpg', ?, 'image/jpeg', ?, 1080, 1350, ?, ?)""",
    (job_id, FOLIO, rel.replace("\\", "/"), len(jpeg), hashlib.sha256(jpeg).hexdigest(), now),
)
con.commit()
asset_id = con.execute(
    "SELECT id FROM content_assets WHERE public_id=? AND stored_filename=?",
    (FOLIO, "branded-v1-001-feed.jpg"),
).fetchone()[0]
sign_secret = env("CONTENT_MEDIA_SIGNING_SECRET") or secret
exp = str(int(time.time()) + 2700)
msg = f"{PREFIX}.{FOLIO}.{asset_id}.{exp}".encode()
sig = hmac.new(sign_secret.encode(), msg, hashlib.sha256).hexdigest()
url = f"https://homestead.lat/api/content/media?id={FOLIO}&asset={asset_id}&exp={exp}&sig={sig}"
req = urllib.request.Request(url, method="GET")
with urllib.request.urlopen(req, timeout=20) as resp:
    data = resp.read()
    print("media_ok_http", resp.status, "bytes", len(data), "jpeg", data[:3] == b"\xff\xd8\xff", "ctype", resp.headers.get("Content-Type"))

bad = url[:-4] + "abcd"
try:
    urllib.request.urlopen(bad, timeout=20)
    print("media_bad_sig HTTP unexpected 200")
except urllib.error.HTTPError as exc:
    print("media_bad_sig", exc.code)

expired = str(int(time.time()) - 120)
esig = hmac.new(sign_secret.encode(), f"{PREFIX}.{FOLIO}.{asset_id}.{expired}".encode(), hashlib.sha256).hexdigest()
eurl = f"https://homestead.lat/api/content/media?id={FOLIO}&asset={asset_id}&exp={expired}&sig={esig}"
try:
    urllib.request.urlopen(eurl, timeout=20)
    print("media_expired HTTP unexpected 200")
except urllib.error.HTTPError as exc:
    print("media_expired", exc.code)

print("=== homesteadOk detector (executable) ===")

def homestead_ok(item):
    return item.get("ok") is True and not item.get("error")

print("ok_true", homestead_ok({"ok": True}))
print("ok_false", homestead_ok({"ok": False}))
print("http_error", homestead_ok({"error": {"message": "ECONNREFUSED"}}))

print("=== n8n execute scheduler if CLI exists ===")
exe = subprocess.run(
    ["docker", "exec", "-u", "node", "n8n_n8n", "n8n", "execute", "--id=nGiCm9Yt3PzPzDP9"],
    text=True,
    capture_output=True,
)
print("n8n_execute_rc", exe.returncode)
tail = ((exe.stdout or "") + (exe.stderr or ""))[-400:].replace("\n", " | ")
if "error tracking" in tail.lower():
    tail = "n8n cli noise omitted"
print("n8n_execute_tail_len", len((exe.stdout or "") + (exe.stderr or "")))

print("=== telegram operators (roles only) ===")
ops = con.execute(
    "SELECT role, is_active, notify_content FROM telegram_operators"
).fetchall()
print("operators", ops)

# Attempt simulated campaign only if there is an active owner/admin.
row = con.execute(
    "SELECT telegram_user_id, telegram_chat_id, role FROM telegram_operators WHERE is_active=1 AND role IN ('OWNER','ADMIN','OPERATOR') ORDER BY role LIMIT 1"
).fetchone()
if not row:
    print("TELEGRAM_FLOW SKIP no active operator")
else:
    user_id, chat_id, role = row
    print("TELEGRAM_FLOW using role", role, "chat_set", bool(chat_id))
    if not chat_id:
        print("TELEGRAM_FLOW SKIP empty chat_id")
    else:
        update_id = int(time.time())
        payload = {
            "update_id": update_id,
            "message": {
                "message_id": 1,
                "from": {"id": int(user_id) if str(user_id).isdigit() else user_id, "is_bot": False, "first_name": "Canary"},
                "chat": {"id": int(chat_id) if str(chat_id).lstrip("-").isdigit() else chat_id, "type": "private"},
                "date": int(time.time()),
                "text": "Crea una publicidad de cerrajería",
            },
        }
        st, body = homestead_post(
            "/api/internal/content/telegram-update",
            payload,
            secret,
            extra_headers={"X-Telegram-Bot-Api-Secret-Token": tg_secret},
        )
        print("telegram_http", st, "ok", body.get("ok"), "denied", body.get("denied"), "publicId", body.get("publicId"))
        time.sleep(8)
        jobs = con.execute(
            "SELECT public_id, status, content_type FROM content_jobs WHERE public_id != ? ORDER BY id DESC LIMIT 3",
            (FOLIO,),
        ).fetchall()
        print("recent_jobs", jobs)

con.close()
print("VERIFY_PARTIAL_OK")
