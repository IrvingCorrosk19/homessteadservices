#!/usr/bin/env python3
"""Read-only n8n + homestead extras. No writes, no secrets."""
import json
import os
import sqlite3
import subprocess
from datetime import datetime, timezone

print("OBSERVED_UTC", datetime.now(timezone.utc).isoformat())


def sh(cmd, timeout=30):
    try:
        return subprocess.check_output(cmd, text=True, stderr=subprocess.STDOUT, timeout=timeout)
    except subprocess.CalledProcessError as exc:
        return (exc.output or str(exc))[:3000]
    except Exception as exc:
        return f"ERR {type(exc).__name__}: {exc}"


def psql(sql):
    return sh(
        [
            "docker",
            "exec",
            "-i",
            "n8n_postgres",
            "psql",
            "-U",
            "n8nuser",
            "-d",
            "n8n",
            "-At",
            "-F",
            "|",
            "-c",
            sql,
        ]
    )


print("=== DEPLOYED_SHA ===")
print(sh(["cat", "/opt/apps/homestead/DEPLOYED_SHA"]).strip())
print("=== homestead_web inspect ===")
print(sh(["docker", "inspect", "-f", "{{.Created}} {{.Id}} {{.Config.Image}} {{.State.StartedAt}} {{.State.Status}}", "homestead_web"]).strip())
print("=== n8n inspect ===")
print(sh(["docker", "inspect", "-f", "{{.Created}} {{.Config.Image}} {{.State.StartedAt}}", "n8n_n8n"]).strip())

print("=== nginx homestead server_name ===")
print(sh(["bash", "-lc", "grep -E 'server_name|listen|proxy_pass' /etc/nginx/sites-enabled/homestead.conf | sed 's/[[:space:]]\\+/ /g'"]).strip())

print("=== n8n workflow columns ===")
print(psql("SELECT column_name FROM information_schema.columns WHERE table_name='workflow_entity' ORDER BY ordinal_position;"))

print("=== ALL workflows ===")
print(psql('SELECT id || chr(9) || name || chr(9) || active::text || chr(9) || "updatedAt"::text FROM workflow_entity ORDER BY name;'))

print("=== webhook_entity ===")
print(psql('SELECT "webhookPath" || chr(9) || method || chr(9) || "workflowId" FROM webhook_entity ORDER BY "webhookPath";'))

print("=== homestead exec last 50 ===")
print(
    psql(
        """
SELECT w.name || chr(9) || e.status || chr(9) || e."startedAt"::text
FROM execution_entity e
JOIN workflow_entity w ON w.id = e."workflowId"
WHERE w.name ILIKE '%HOMESTEAD%'
ORDER BY e."startedAt" DESC
LIMIT 50;
"""
    )
)

print("=== homestead exec counts ===")
print(
    psql(
        """
SELECT w.name || chr(9) || e.status || chr(9) || COUNT(*)::text
FROM execution_entity e
JOIN workflow_entity w ON w.id = e."workflowId"
WHERE w.name ILIKE '%HOMESTEAD%'
GROUP BY w.name, e.status
ORDER BY w.name, e.status;
"""
    )
)

print("=== all workflow exec counts ===")
print(
    psql(
        """
SELECT w.name || chr(9) || w.active::text || chr(9) || COALESCE(x.n,'0') || chr(9) || COALESCE(x.last,'never')
FROM workflow_entity w
LEFT JOIN (
  SELECT "workflowId", COUNT(*)::text AS n, MAX("startedAt")::text AS last
  FROM execution_entity
  GROUP BY "workflowId"
) x ON x."workflowId" = w.id
ORDER BY w.name;
"""
    )
)

print("=== 9TG / BrokerPro ===")
print(psql("SELECT id || chr(9) || name || chr(9) || active::text FROM workflow_entity WHERE name ILIKE '%TG%' OR name ILIKE '%BP%' OR name ILIKE '%Broker%' OR name ILIKE '%gateway%';"))

print("=== n8n prune / vars names ===")
print(psql("SELECT id || chr(9) || key FROM variables_entity ORDER BY key;"))
print(psql("SELECT COUNT(*) FROM credentials_entity;"))

db = "/opt/apps/homestead/data/homestead.sqlite"
con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
con.row_factory = sqlite3.Row

print("=== operators roles ===")
try:
    for row in con.execute("PRAGMA table_info(telegram_operators)"):
        print("col", row["name"])
    for row in con.execute("SELECT role, is_active, COUNT(*) FROM telegram_operators GROUP BY role, is_active"):
        print(tuple(row))
except Exception as exc:
    print(exc)

print("=== engine state ===")
for row in con.execute("SELECT key, value FROM automation_engine_state"):
    print(tuple(row))

print("=== publications fail sample ===")
for row in con.execute(
    """
SELECT platform, dry_run, status, COUNT(*)
FROM content_publications
GROUP BY platform, dry_run, status
"""
):
    print(tuple(row))

print("=== failed pub last 8 sanitized ===")
for row in con.execute(
    """
SELECT public_id, platform, status, substr(COALESCE(error,''),1,80), created_at
FROM content_publications
WHERE status='FAILED'
ORDER BY id DESC
LIMIT 8
"""
):
    print(tuple(row))

print("=== published jobs ===")
for row in con.execute(
    "SELECT public_id, status, published_at, campaign_public_id, photo_batch_id FROM content_jobs WHERE status IN ('PUBLISHED','SIMULATED','SCHEDULED','AWAITING_APPROVAL') ORDER BY public_id"
):
    print(tuple(row))

print("=== photo batches ===")
for row in con.execute("SELECT public_id, status, member_count FROM content_photo_batches ORDER BY public_id"):
    print(tuple(row))

print("=== content_settings full non-secret ===")
for row in con.execute("PRAGMA table_info(content_settings)"):
    print("col", row["name"])
print(tuple(con.execute("SELECT timezone, mode, dry_run, paused, max_posts_per_day, min_hours_between_posts, platforms_json FROM content_settings WHERE id=1").fetchone()))

print("=== service_request statuses ===")
for row in con.execute("SELECT status, is_test, COUNT(*) FROM service_requests GROUP BY status, is_test"):
    print(tuple(row))

print("=== appointments statuses ===")
for row in con.execute("SELECT status, COUNT(*) FROM revenue_appointments GROUP BY status"):
    print(tuple(row))

print("=== leads pipeline ===")
for row in con.execute("SELECT pipeline_stage, COUNT(*) FROM revenue_leads GROUP BY pipeline_stage"):
    print(tuple(row))

print("=== outbox types ===")
for row in con.execute("SELECT event_type, status, COUNT(*) FROM automation_outbox GROUP BY event_type, status"):
    print(tuple(row))

print("=== backup script exists ===")
print("production-backup", os.path.isfile("/opt/apps/homestead/deploy/vps/production-backup.sh"))
print(sh(["bash", "-lc", "ls -lt /opt/backups | head -5; ls -lt /var/log/homestead-backup.log 2>/dev/null | head -2; tail -20 /var/log/homestead-backup.log 2>/dev/null"]).strip())

print("=== homestead git in deploy dir ===")
print(sh(["bash", "-lc", "cd /opt/apps/homestead && git rev-parse HEAD 2>/dev/null; git log -1 --format='%h %ci %s' 2>/dev/null; test -d .git && echo HAS_GIT || echo NO_GIT"]).strip())

print("DONE")
