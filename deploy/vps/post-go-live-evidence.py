#!/usr/bin/env python3
"""Post go-live evidence. Never prints tokens."""
import sqlite3
import subprocess
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

DB = "/opt/apps/homestead/data/homestead.sqlite"
PANAMA = ZoneInfo("America/Panama")
JOB = "HC-2026-000024"


def env(key):
    try:
        return subprocess.check_output(
            ["docker", "exec", "homestead_web", "printenv", key],
            text=True,
            stderr=subprocess.DEVNULL,
        ).strip()
    except subprocess.CalledProcessError:
        return ""


def sh(cmd):
    return subprocess.check_output(cmd, text=True, stderr=subprocess.STDOUT).strip()


now = datetime.now(timezone.utc)
print("panama_now", now.astimezone(PANAMA).isoformat())
print("CONTENT_DRY_RUN", env("CONTENT_DRY_RUN") or "EMPTY")
print("CONTENT_MODE", env("CONTENT_MODE") or "EMPTY")
print("CONTENT_PUBLISH_ENABLED", env("CONTENT_PUBLISH_ENABLED") or "EMPTY")
print("health", sh(["curl", "-sS", "-o", "/dev/null", "-w", "%{http_code}", "https://homestead.lat/api/health"]))
print("n8n_workflows")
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
            "SELECT id || '|' || name || '|' || active FROM workflow_entity WHERE name ILIKE '%HOMESTEAD%' ORDER BY name;",
        ]
    )
)
con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
con.row_factory = sqlite3.Row
print("integrity", con.execute("PRAGMA integrity_check").fetchone()[0])
print("requests", con.execute("SELECT COUNT(*) n FROM service_requests").fetchone()["n"])
print("appointments", con.execute("SELECT COUNT(*) n FROM revenue_appointments").fetchone()["n"])
print("settings", dict(con.execute("SELECT dry_run, paused, mode, approval_required FROM content_settings WHERE id=1").fetchone()))
print("first_job", dict(con.execute("SELECT public_id, status, live_once FROM content_jobs WHERE public_id=?", (JOB,)).fetchone()))
print("live_pubs")
for row in con.execute(
    "SELECT platform, status, permalink FROM content_publications WHERE public_id=? AND dry_run=0",
    (JOB,),
):
    print(dict(row))
due = list(
    con.execute(
        """SELECT public_id, recommended_publish_at FROM content_jobs
           WHERE status='SCHEDULED' AND recommended_publish_at <= ?""",
        (now.isoformat().replace("+00:00", "Z"),),
    )
)
print("DUE_NOW", len(due), [dict(r) for r in due])
print("FUTURE")
for row in con.execute(
    """SELECT j.public_id, j.recommended_publish_at, p.public_id piece
       FROM content_jobs j
       LEFT JOIN campaign_pieces p ON p.content_job_id=j.public_id
       WHERE j.status='SCHEDULED' ORDER BY j.recommended_publish_at"""
):
    print(row["public_id"], row["piece"], row["recommended_publish_at"])
print("EVIDENCE_DONE")
con.close()
