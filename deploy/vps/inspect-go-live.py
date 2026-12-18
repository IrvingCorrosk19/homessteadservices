#!/usr/bin/env python3
"""Read-only go-live queue inspect. Never prints tokens."""
import json
import sqlite3
import subprocess
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

DB = "/opt/apps/homestead/data/homestead.sqlite"
PANAMA = ZoneInfo("America/Panama")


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
print("utc_now", now.isoformat())
print("panama_now", now.astimezone(PANAMA).isoformat())
print("CONTENT_DRY_RUN", env("CONTENT_DRY_RUN") or "EMPTY")
print("CONTENT_MODE", env("CONTENT_MODE") or "EMPTY")
print("CONTENT_PUBLISH_ENABLED", env("CONTENT_PUBLISH_ENABLED") or "EMPTY")
print("META_PAGE_ACCESS_TOKEN", "SET" if env("META_PAGE_ACCESS_TOKEN") else "EMPTY")
print("FACEBOOK_PAGE_ID", env("FACEBOOK_PAGE_ID") or "EMPTY")
print("INSTAGRAM_ACCOUNT_ID", env("INSTAGRAM_ACCOUNT_ID") or "EMPTY")
print("OPENAI_API_KEY", "SET" if env("OPENAI_API_KEY") else "EMPTY")

con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
con.row_factory = sqlite3.Row
print("integrity", con.execute("PRAGMA integrity_check").fetchone()[0])
print("requests", con.execute("SELECT COUNT(*) n FROM service_requests").fetchone()["n"])
print("appointments", con.execute("SELECT COUNT(*) n FROM revenue_appointments").fetchone()["n"])
print("settings", dict(con.execute("SELECT dry_run, paused, mode, approval_required, timezone, platforms, max_posts_per_day, min_hours_between_posts FROM content_settings WHERE id=1").fetchone()))

print("=== campaigns ===")
for row in con.execute("SELECT public_id, status, is_test, schedule_note FROM campaigns ORDER BY id"):
    print(dict(row))

print("=== CM-2026-000002 pieces ===")
for row in con.execute(
    """SELECT public_id, status, version, approved_version, format, overlay_text, content_job_id, scheduled_at,
              instr(copy,'precio') p, instr(lower(copy),'garant') g, instr(lower(copy),'24/7') t, instr(copy,'CP-PENDING') pending
       FROM campaign_pieces WHERE campaign_id='CM-2026-000002' ORDER BY id"""
):
    print(
        row["public_id"],
        row["format"],
        row["status"],
        f"v{row['version']}/a{row['approved_version']}",
        row["content_job_id"] or "-",
        row["scheduled_at"],
        "pending" if row["pending"] else "ids_ok",
    )

print("=== jobs SCHEDULED/PUBLISHING/SIMULATED ===")
for row in con.execute(
    """SELECT public_id, status, live_once, approved_version, recommended_publish_at, campaign_public_id, mix_type
       FROM content_jobs WHERE status IN ('SCHEDULED','PUBLISHING','SIMULATED','AWAITING_APPROVAL','APPROVED','NEEDS_REVIEW')
       ORDER BY recommended_publish_at"""
):
    at = row["recommended_publish_at"]
    due = ""
    if at:
        try:
            dt = datetime.fromisoformat(at.replace("Z", "+00:00"))
            due = "OVERDUE" if dt <= now else "FUTURE"
            due += " " + dt.astimezone(PANAMA).strftime("%Y-%m-%d %H:%M %Z")
        except Exception:
            due = "PARSE"
    print(row["public_id"], row["status"], "live_once", row["live_once"], "av", row["approved_version"], row["campaign_public_id"] or "-", due)

print("=== HC-2026-000024 ===")
job = con.execute("SELECT * FROM content_jobs WHERE public_id='HC-2026-000024'").fetchone()
if job:
    keys = ["public_id", "status", "live_once", "approved_version", "approved_at", "recommended_publish_at", "campaign_public_id", "last_error"]
    print({k: job[k] for k in keys if k in job.keys()})
print("publications")
for row in con.execute(
    "SELECT platform, dry_run, status, substr(external_post_id,1,40) ext, substr(permalink,1,80) permalink FROM content_publications WHERE public_id='HC-2026-000024' ORDER BY id"
):
    print(dict(row))
print("assets branded", con.execute("SELECT id, version, stored_filename, size, width, height FROM content_assets WHERE public_id='HC-2026-000024' AND asset_type='BRANDED'").fetchall())
print("job_dup", con.execute("SELECT COUNT(*) n, COUNT(DISTINCT content_job_id) u FROM campaign_pieces WHERE campaign_id='CM-2026-000002' AND format='SINGLE_IMAGE'").fetchone())
print("approved_events", con.execute("SELECT COUNT(*) n FROM campaign_events WHERE campaign_id='CM-2026-000002' AND event='APPROVED'").fetchone()["n"])

print("=== copy scan ===")
for row in con.execute("SELECT public_id, copy FROM campaign_pieces WHERE campaign_id='CM-2026-000002' AND format='SINGLE_IMAGE'"):
    text = (row["copy"] or "").lower()
    hits = [w for w in ("precio", "garant", "24/7", "testimonio", "descuento", "cupo", "trabajo real") if w in text]
    print(row["public_id"], "HITS" if hits else "CLEAN", ",".join(hits))

print("INSPECT_DONE")
con.close()
