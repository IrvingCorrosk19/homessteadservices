#!/usr/bin/env python3
"""Flip CONTENT_DRY_RUN to false after first live post is verified. Keep ASSISTED. No secrets printed."""
import sqlite3
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ENV = Path("/opt/apps/homestead/deploy/vps/.env")
DB = "/opt/apps/homestead/data/homestead.sqlite"
JOB = "HC-2026-000024"
PANAMA = ZoneInfo("America/Panama")


def sh(cmd):
    return subprocess.check_output(cmd, text=True, stderr=subprocess.STDOUT).strip()


def env_container(key):
    try:
        return subprocess.check_output(
            ["docker", "exec", "homestead_web", "printenv", key],
            text=True,
            stderr=subprocess.DEVNULL,
        ).strip()
    except subprocess.CalledProcessError:
        return ""


con = sqlite3.connect(DB)
con.row_factory = sqlite3.Row
pubs = list(
    con.execute(
        "SELECT platform, status FROM content_publications WHERE public_id=? AND dry_run=0 AND status='PUBLISHED'",
        (JOB,),
    )
)
platforms = {row["platform"] for row in pubs}
if platforms != {"instagram", "facebook"}:
    raise SystemExit(f"REFUSE_FLIP missing live posts {platforms}")
job = con.execute("SELECT status FROM content_jobs WHERE public_id=?", (JOB,)).fetchone()
if not job or job["status"] != "PUBLISHED":
    raise SystemExit("REFUSE_FLIP job not PUBLISHED")

now = datetime.now(timezone.utc).isoformat()
held = con.execute(
    """UPDATE content_jobs
       SET last_error = 'held_overdue_at_go_live', status = 'AWAITING_APPROVAL', updated_at = ?
       WHERE status = 'SCHEDULED'
         AND recommended_publish_at IS NOT NULL
         AND recommended_publish_at <= ?
         AND public_id != ?""",
    (now, now, JOB),
).rowcount
print("HELD_OVERDUE", held)
con.execute("UPDATE content_settings SET dry_run = 0, mode = 'ASSISTED', updated_at = ? WHERE id = 1", (now,))
con.commit()
upcoming = list(
    con.execute(
        """SELECT public_id, status, recommended_publish_at, campaign_public_id, approved_version
           FROM content_jobs WHERE status='SCHEDULED' ORDER BY recommended_publish_at"""
    )
)
print("SCHEDULED_REMAINING", len(upcoming))
for row in upcoming:
    print("upcoming", dict(row))
con.close()

text = ENV.read_text(encoding="utf-8", errors="replace").splitlines()
out = []
found_dry = found_mode = False
for line in text:
    if line.startswith("CONTENT_DRY_RUN="):
        out.append("CONTENT_DRY_RUN=false")
        found_dry = True
    elif line.startswith("CONTENT_MODE="):
        out.append("CONTENT_MODE=ASSISTED")
        found_mode = True
    else:
        out.append(line)
if not found_dry:
    out.append("CONTENT_DRY_RUN=false")
if not found_mode:
    out.append("CONTENT_MODE=ASSISTED")
ENV.write_text("\n".join(out) + "\n", encoding="utf-8")
print("ENV_DRY_RUN false")
print("ENV_MODE ASSISTED")

subprocess.check_call(
    [
        "docker",
        "compose",
        "--project-name",
        "homestead",
        "up",
        "-d",
        "--no-build",
        "--force-recreate",
        "homestead_web",
    ],
    cwd="/opt/apps/homestead/deploy/vps",
)
for i in range(24):
    st = sh(["docker", "inspect", "-f", "{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}", "homestead_web"])
    print(f"t={i+1}", st)
    if "running healthy" in st:
        break
    subprocess.check_call(["sleep", "5"])
print("CONTENT_DRY_RUN", env_container("CONTENT_DRY_RUN") or "EMPTY")
print("CONTENT_MODE", env_container("CONTENT_MODE") or "EMPTY")
print("CONTENT_PUBLISH_ENABLED", env_container("CONTENT_PUBLISH_ENABLED") or "EMPTY")
if env_container("CONTENT_DRY_RUN").lower() != "false":
    raise SystemExit("FLIP_FAILED dry_run still true")
if env_container("CONTENT_MODE") != "ASSISTED":
    raise SystemExit("FLIP_FAILED mode")
print("panama_now", datetime.now(PANAMA).isoformat())
print("FLIP_OK")
