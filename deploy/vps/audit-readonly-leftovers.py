#!/usr/bin/env python3
"""Read-only leftovers. No writes. No secrets. No Telegram send."""
import json
import sqlite3
import subprocess
import urllib.request

print("=== backup log ===")
try:
    print(subprocess.check_output(["bash", "-lc", "tail -30 /var/log/homestead-backup.log"], text=True, timeout=10))
except Exception as exc:
    print(type(exc).__name__, exc)

print("=== backup script head ===")
try:
    print(subprocess.check_output(["bash", "-lc", "sed -n '1,80p' /opt/apps/homestead/deploy/vps/production-backup.sh"], text=True, timeout=10))
except Exception as exc:
    print(type(exc).__name__)

print("=== n8n vars table names ===")
print(subprocess.check_output(
    ["docker", "exec", "n8n_postgres", "psql", "-U", "n8nuser", "-d", "n8n", "-At", "-c",
     "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name ILIKE '%var%' OR table_name ILIKE '%cred%' ORDER BY 1;"],
    text=True, timeout=15))

print("=== Content Studio + request last exec any status ===")
print(subprocess.check_output(
    ["docker", "exec", "n8n_postgres", "psql", "-U", "n8nuser", "-d", "n8n", "-At", "-c",
     """SELECT w.name, COUNT(*), MAX(e.\"startedAt\") FROM execution_entity e JOIN workflow_entity w ON w.id=e.\"workflowId\" GROUP BY w.name;"""],
    text=True, timeout=15))

db = "/opt/apps/homestead/data/homestead.sqlite"
con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
print("=== content_jobs cols ===")
print([r[1] for r in con.execute("PRAGMA table_info(content_jobs)")])
print("=== jobs by status detail ===")
for row in con.execute("SELECT public_id, status, photo_batch_id, campaign_public_id, live_once FROM content_jobs ORDER BY public_id"):
    print(row)
print("=== telegram updates range ===")
print(con.execute("SELECT COUNT(*), MIN(received_at), MAX(received_at) FROM content_telegram_updates").fetchone())
print("=== content_telegram_updates cols ===")
print([r[1] for r in con.execute("PRAGMA table_info(content_telegram_updates)")])
print("=== publications published jobs ===")
for row in con.execute("SELECT public_id, platform, status, dry_run, substr(COALESCE(error,''),1,90) FROM content_publications WHERE status='PUBLISHED' ORDER BY id"):
    print(row)
print("=== batches ===")
print([r[1] for r in con.execute("PRAGMA table_info(content_photo_batches)")])
for row in con.execute("SELECT public_id, status FROM content_photo_batches"):
    print(row)
print("=== last events content ===")
for row in con.execute("SELECT public_id, event, created_at FROM content_events ORDER BY id DESC LIMIT 12"):
    print(row)

print("=== telegram webhook info url only ===")
try:
    token = subprocess.check_output(["docker", "exec", "homestead_web", "printenv", "TELEGRAM_BOT_TOKEN"], text=True, timeout=10).strip()
    req = urllib.request.Request(f"https://api.telegram.org/bot{token}/getWebhookInfo")
    with urllib.request.urlopen(req, timeout=15) as resp:
        data = json.loads(resp.read().decode())
    result = data.get("result") or {}
    print({
        "ok": data.get("ok"),
        "url_host_path": (result.get("url") or "").split("?")[0],
        "has_custom_certificate": result.get("has_custom_certificate"),
        "pending_update_count": result.get("pending_update_count"),
        "last_error_date": result.get("last_error_date"),
        "last_error_message": (result.get("last_error_message") or "")[:120],
        "max_connections": result.get("max_connections"),
        "ip_address": result.get("ip_address"),
        "allowed_updates": result.get("allowed_updates"),
    })
except Exception as exc:
    print("webhook_blocked", type(exc).__name__)

print("DONE")
