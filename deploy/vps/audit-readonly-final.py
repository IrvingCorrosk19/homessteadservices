#!/usr/bin/env python3
import json, sqlite3, subprocess, urllib.request
con = sqlite3.connect("file:/opt/apps/homestead/data/homestead.sqlite?mode=ro", uri=True)
print("telegram_updates_cols", [r[1] for r in con.execute("PRAGMA table_info(content_telegram_updates)")])
print("updates_minmax", con.execute("SELECT COUNT(*), MIN(created_at), MAX(created_at) FROM content_telegram_updates").fetchone())
print("events_minmax", con.execute("SELECT MIN(created_at), MAX(created_at) FROM content_events").fetchone())
print("published_pubs")
for row in con.execute("SELECT public_id, platform, dry_run, status FROM content_publications WHERE status='PUBLISHED' ORDER BY id"):
    print(row)
print("approved_jobs_slots")
for row in con.execute("SELECT public_id, status, recommended_publish_at, approved_at FROM content_jobs WHERE status IN ('APPROVED','SCHEDULED','PUBLISHED','NEEDS_REVIEW') ORDER BY public_id"):
    print(row)
print("n8n_vars")
print(subprocess.check_output(["docker","exec","n8n_postgres","psql","-U","n8nuser","-d","n8n","-At","-c","SELECT key FROM variables ORDER BY key;"], text=True))
print("backup_perm")
print(subprocess.check_output(["bash","-lc","ls -l /opt/apps/homestead/deploy/vps/production-backup.sh; ls -ld /opt/backups /var/log/homestead-backup.log"], text=True))
print("dated_backups_oct")
print(subprocess.check_output(["bash","-lc","ls -d /opt/backups/202610* 2>/dev/null | tail; ls -d /opt/backups/202609* 2>/dev/null | tail"], text=True))
token = subprocess.check_output(["docker","exec","homestead_web","printenv","TELEGRAM_BOT_TOKEN"], text=True).strip()
req = urllib.request.Request(f"https://api.telegram.org/bot{token}/getWebhookInfo")
with urllib.request.urlopen(req, timeout=15) as resp:
    data = json.loads(resp.read().decode())
r = data.get("result") or {}
print("webhook", json.dumps({
    "ok": data.get("ok"),
    "url": (r.get("url") or "").split("?")[0],
    "pending_update_count": r.get("pending_update_count"),
    "last_error_date": r.get("last_error_date"),
    "last_error_message": (r.get("last_error_message") or "")[:160],
    "max_connections": r.get("max_connections"),
    "has_custom_certificate": r.get("has_custom_certificate"),
}))
print("DONE")
