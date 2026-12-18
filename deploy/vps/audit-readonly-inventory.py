#!/usr/bin/env python3
"""READ-ONLY Homestead/n8n inventory. No writes, no secrets, no workflow runs."""
import os
import sqlite3
import subprocess
from datetime import datetime, timezone

NOW = datetime.now(timezone.utc).isoformat()
print("OBSERVED_UTC", NOW)
print("HOST", os.uname().nodename if hasattr(os, "uname") else "vps")


def run(cmd, timeout=25):
    try:
        return subprocess.check_output(cmd, text=True, stderr=subprocess.STDOUT, timeout=timeout).strip()
    except subprocess.CalledProcessError as exc:
        return (exc.output or str(exc)).strip()[:2000]
    except Exception as exc:
        return f"ERR {type(exc).__name__}"


def env_flag(container, key):
    try:
        val = subprocess.check_output(
            ["docker", "exec", container, "printenv", key],
            text=True,
            stderr=subprocess.DEVNULL,
            timeout=10,
        ).strip()
        return ("SET" if val else "EMPTY"), (val if key in (
            "CONTENT_DRY_RUN", "CONTENT_MODE", "CONTENT_STUDIO_ENABLED",
            "CONTENT_PUBLISH_ENABLED", "CONTENT_TIMEZONE", "META_GRAPH_VERSION",
            "OPENAI_TEXT_MODEL", "OPENAI_IMAGE_MODEL", "AUTOMATION_DISPATCH_ENABLED",
            "AUTONOMOUS_OPERATIONS_DRY_RUN", "AI_CONCIERGE_ENABLED",
            "AI_CONCIERGE_DRY_RUN", "REVENUE_ENGINE_DRY_RUN",
            "MARKETING_INTELLIGENCE_DRY_RUN", "AUTONOMOUS_DEFAULT_LEVEL",
        ) else "")
    except subprocess.CalledProcessError:
        return "MISSING", ""


print("=== docker homestead/n8n ===")
print(run(["docker", "ps", "-a", "--format", "{{.Names}} {{.Image}} {{.Status}} {{.Ports}}"]))

print("=== compose files ===")
for path in (
    "/opt/apps/homestead/deploy/vps/docker-compose.yml",
    "/opt/apps/n8n/docker-compose.yml",
):
    print(path, "EXISTS" if os.path.isfile(path) else "MISSING")

print("=== homestead dirs ===")
print(run(["ls", "-la", "/opt/apps/homestead"]))
print(run(["ls", "-la", "/opt/apps/homestead/data"]))
print("sqlite", "EXISTS" if os.path.isfile("/opt/apps/homestead/data/homestead.sqlite") else "MISSING")

print("=== homestead_web env flags ===")
for key in [
    "CONTENT_DRY_RUN", "CONTENT_MODE", "CONTENT_STUDIO_ENABLED", "CONTENT_PUBLISH_ENABLED",
    "CONTENT_TIMEZONE", "META_GRAPH_VERSION", "OPENAI_TEXT_MODEL", "OPENAI_IMAGE_MODEL",
    "AUTOMATION_DISPATCH_ENABLED", "AUTONOMOUS_OPERATIONS_DRY_RUN", "AI_CONCIERGE_ENABLED",
    "AI_CONCIERGE_DRY_RUN", "REVENUE_ENGINE_DRY_RUN", "MARKETING_INTELLIGENCE_DRY_RUN",
    "AUTONOMOUS_DEFAULT_LEVEL", "TELEGRAM_BOT_TOKEN", "META_PAGE_ACCESS_TOKEN",
    "OPENAI_API_KEY", "N8N_HOMESTEAD_WEBHOOK_SECRET", "ADMIN_PASSWORD",
    "FACEBOOK_PAGE_ID", "INSTAGRAM_ACCOUNT_ID", "SMTP_PASS",
]:
    flag, shown = env_flag("homestead_web", key)
    print(f"{key}={shown or flag}")

print("=== health ===")
print("loopback", run(["curl", "-sS", "-m", "8", "-o", "/dev/null", "-w", "%{http_code}", "http://127.0.0.1:3091/api/health"]))
print("public", run(["curl", "-sS", "-m", "8", "-o", "/dev/null", "-w", "%{http_code}", "https://homestead.lat/api/health"]))
print("n8n_healthz", run(["curl", "-sS", "-m", "8", "http://127.0.0.1:8083/healthz"]))

print("=== n8n version ===")
print(run(["docker", "exec", "n8n_n8n", "n8n", "--version"]))

print("=== nginx sites (names only) ===")
print(run(["ls", "/etc/nginx/sites-enabled"]))
print(run(["ls", "/etc/nginx/conf.d"]))

print("=== backups ===")
print(run(["ls", "-lt", "/opt/backups"]))
print(run(["bash", "-lc", "ls -lt /opt/backups/homestead* 2>/dev/null | head -20"]))
print(run(["bash", "-lc", "ls -lt /opt/backups/n8n 2>/dev/null | head -15"]))

print("=== cron ===")
print(run(["bash", "-lc", "crontab -l 2>/dev/null | head -40 || true"]))
print(run(["bash", "-lc", "ls /etc/cron.d 2>/dev/null"]))

print("=== systemd homestead/n8n ===")
print(run(["bash", "-lc", "systemctl list-units --type=service --all | grep -Ei 'homestead|n8n|docker|nginx' | head -30"]))

print("=== n8n workflows ALL ===")
print(
    run(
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
            "-F",
            "|",
            "-c",
            "SELECT id, name, active, updatedAt FROM workflow_entity ORDER BY name;",
        ]
    )
)

print("=== n8n homestead exec sample ===")
print(
    run(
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
            "-F",
            "|",
            "-c",
            """
SELECT w.name, e.status, e.startedAt, e.stoppedAt
FROM execution_entity e
JOIN workflow_entity w ON w.id = e.\"workflowId\"
WHERE w.name ILIKE '%HOMESTEAD%'
ORDER BY e.startedAt DESC
LIMIT 40;
""",
        ]
    )
)

print("=== n8n webhooks homestead ===")
print(
    run(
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
            "-F",
            "|",
            "-c",
            """
SELECT webhookPath, method, workflowId
FROM webhook_entity
ORDER BY webhookPath;
""",
        ]
    )
)

print("=== sqlite readonly ===")
db = "/opt/apps/homestead/data/homestead.sqlite"
con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
print("integrity", con.execute("PRAGMA integrity_check").fetchone()[0])
print("=== tables counts ===")
tables = [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")]
print("table_count", len(tables))
print("tables", ",".join(tables))
for table in tables:
    try:
        n = con.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
        print(f"count {table} {n}")
    except Exception as exc:
        print(f"count {table} ERR {type(exc).__name__}")

print("=== content_jobs status ===")
try:
    for row in con.execute("SELECT status, COUNT(*) FROM content_jobs GROUP BY status"):
        print(row)
except Exception as exc:
    print(exc)

print("=== campaigns ===")
try:
    for row in con.execute("SELECT public_id, status, is_test FROM campaigns"):
        print(row)
except Exception as exc:
    print("campaigns", exc)

print("=== publications live vs dry ===")
try:
    for row in con.execute("SELECT dry_run, status, COUNT(*) FROM content_publications GROUP BY dry_run, status"):
        print(row)
except Exception as exc:
    print(exc)

print("=== operators count ===")
try:
    for row in con.execute("SELECT status, COUNT(*) FROM telegram_operators GROUP BY status"):
        print(row)
except Exception as exc:
    print(exc)

print("=== outbox status ===")
try:
    for row in con.execute("SELECT status, COUNT(*) FROM automation_outbox GROUP BY status"):
        print(row)
except Exception as exc:
    print(exc)

print("=== settings ===")
try:
    row = con.execute(
        "SELECT timezone, mode, dry_run, paused, max_posts_per_day, min_hours_between_posts FROM content_settings WHERE id=1"
    ).fetchone()
    print(row)
except Exception as exc:
    print(exc)

print("=== scheduled upcoming ===")
try:
    for row in con.execute(
        "SELECT public_id, status, recommended_publish_at, campaign_public_id FROM content_jobs WHERE status IN ('SCHEDULED','AWAITING_APPROVAL') ORDER BY recommended_publish_at LIMIT 20"
    ):
        print(row)
except Exception as exc:
    print(exc)

print("=== request/appt counts ===")
try:
    print("requests", con.execute("SELECT COUNT(*) FROM service_requests").fetchone()[0])
    print("appts", con.execute("SELECT COUNT(*) FROM revenue_appointments").fetchone()[0])
except Exception as exc:
    print(exc)

print("READONLY_DONE")
