#!/usr/bin/env python3
"""Read-only campaign/job/test-exclusion inspect. Never prints tokens or secrets."""
import json
import sqlite3
import subprocess
import time
import urllib.error
import urllib.request

DB = "/opt/apps/homestead/data/homestead.sqlite"
CAM = "CM-2026-000002"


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


def homestead_post(path, payload, secret, timeout=60):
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
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, json.loads(resp.read().decode() or "{}")
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode() if exc.fp else ""
        try:
            parsed = json.loads(raw) if raw else {}
        except json.JSONDecodeError:
            parsed = {"raw": raw[:180]}
        return exc.code, parsed


print("=== flags ===")
print("CONTENT_DRY_RUN", env("CONTENT_DRY_RUN") or "EMPTY")
print("CONTENT_MODE", env("CONTENT_MODE") or "EMPTY")
print("CONTENT_PUBLISH_ENABLED", env("CONTENT_PUBLISH_ENABLED") or "EMPTY")
print("META_PAGE_ACCESS_TOKEN", "SET" if env("META_PAGE_ACCESS_TOKEN") else "EMPTY")
print("FACEBOOK_PAGE_ID", env("FACEBOOK_PAGE_ID") or "EMPTY")
print("INSTAGRAM_ACCOUNT_ID", env("INSTAGRAM_ACCOUNT_ID") or "EMPTY")
secret = env("N8N_HOMESTEAD_WEBHOOK_SECRET")
print("HOMESTEAD_SECRET", "SET" if secret else "EMPTY")

con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
con.row_factory = sqlite3.Row

print("=== campaign ===")
cam = con.execute(
    "SELECT public_id, status, is_test, schedule_note, scheduled_horizon_days, approval_manifest FROM campaigns WHERE public_id=?",
    (CAM,),
).fetchone()
if not cam:
    print("CAMPAIGN_MISSING")
else:
    print("campaign", cam["public_id"], "status", cam["status"], "is_test", cam["is_test"])
    print("horizon_days", cam["scheduled_horizon_days"])
    print("schedule_note", (cam["schedule_note"] or "")[:240])
    manifest = cam["approval_manifest"] or ""
    print("approval_manifest_len", len(manifest))

print("=== pieces ===")
pieces = con.execute(
    """SELECT public_id, status, version, approved_version, pillar, format, overlay_text, cta,
              content_job_id, scheduled_at, destination_url, copy
       FROM campaign_pieces WHERE campaign_id=? ORDER BY id""",
    (CAM,),
).fetchall()
print("piece_count", len(pieces))
job_ids = []
for p in pieces:
    job_ids.append(p["content_job_id"] or "")
    pending = "CP-PENDING" in (p["copy"] or "") or "CP-PENDING" in (p["destination_url"] or "")
    print(
        "piece",
        p["public_id"],
        p["format"],
        p["pillar"],
        p["status"],
        f"v{p['version']}/a{p['approved_version']}",
        "job",
        p["content_job_id"] or "-",
        "at",
        p["scheduled_at"] or "-",
        "pending_placeholder",
        pending,
    )

feed = [p for p in pieces if p["format"] == "SINGLE_IMAGE"]
print("feed_count", len(feed))
unique_jobs = sorted({j for j in job_ids if j})
print("unique_content_jobs", len(unique_jobs))
print("duplicate_job_links", len([j for j in unique_jobs if job_ids.count(j) > 1]))

print("=== content_jobs for campaign ===")
if unique_jobs:
    q = ",".join("?" * len(unique_jobs))
    jobs = con.execute(
        f"SELECT public_id, status, live_once, approved_version, campaign_public_id FROM content_jobs WHERE public_id IN ({q})",
        unique_jobs,
    ).fetchall()
    print("job_rows", len(jobs))
    for j in jobs:
        print("job", j["public_id"], j["status"], "live_once", j["live_once"], "av", j["approved_version"])
    extra = con.execute(
        "SELECT COUNT(*) n FROM content_jobs WHERE campaign_public_id=?",
        (CAM,),
    ).fetchone()["n"]
    print("jobs_with_campaign_id", extra)
    print("JOB_DUP_OK", extra == len(unique_jobs) == len(feed))
else:
    print("JOB_DUP_OK", False)

print("=== campaign_events APPROVED ===")
events = con.execute(
    "SELECT event, detail, created_at FROM campaign_events WHERE campaign_id=? ORDER BY id",
    (CAM,),
).fetchall()
approved = [e for e in events if e["event"] == "APPROVED"]
print("event_count", len(events))
print("approved_event_count", len(approved))
for e in approved:
    print("approved_at", e["created_at"], "detail", (e["detail"] or "")[:40])

print("=== is_test exclusion snapshot ===")
print("service_requests_test", con.execute("SELECT COUNT(*) n FROM service_requests WHERE is_test=1").fetchone()["n"])
print("service_requests_live", con.execute("SELECT COUNT(*) n FROM service_requests WHERE COALESCE(is_test,0)=0").fetchone()["n"])
print("leads_test", con.execute("SELECT COUNT(*) n FROM revenue_leads WHERE is_test=1").fetchone()["n"])
print("jobs_test", con.execute("SELECT COUNT(*) n FROM revenue_jobs WHERE is_test=1").fetchone()["n"])
print(
    "appointments_on_test_leads",
    con.execute(
        """SELECT COUNT(*) n FROM revenue_appointments a
           JOIN revenue_leads l ON l.lead_id=a.lead_id WHERE l.is_test=1"""
    ).fetchone()["n"],
)
print(
    "sla_due_including_tests",
    con.execute(
        """SELECT COUNT(*) n FROM service_requests r
           LEFT JOIN revenue_leads l ON l.lead_id=r.public_id
           WHERE r.status='NEW' AND r.created_at <= datetime('now','-15 minutes')
             AND r.created_at >= datetime('now','-24 hours')
             AND (r.snoozed_until IS NULL OR r.snoozed_until <= datetime('now'))
             AND (r.sla_first_alerted_at IS NULL OR r.sla_first_alerted_at='')"""
    ).fetchone()["n"],
)
print(
    "sla_due_excluding_tests",
    con.execute(
        """SELECT COUNT(*) n FROM service_requests r
           LEFT JOIN revenue_leads l ON l.lead_id=r.public_id
           WHERE r.status='NEW' AND r.created_at <= datetime('now','-15 minutes')
             AND r.created_at >= datetime('now','-24 hours')
             AND (r.snoozed_until IS NULL OR r.snoozed_until <= datetime('now'))
             AND (r.sla_first_alerted_at IS NULL OR r.sla_first_alerted_at='')
             AND COALESCE(r.is_test,0)=0 AND COALESCE(l.is_test,0)=0"""
    ).fetchone()["n"],
)
print(
    "rescue_ids_including_tests",
    con.execute(
        """SELECT COUNT(*) n FROM revenue_leads l
           JOIN revenue_customers c ON c.id=l.customer_id
           WHERE l.dismissed_at IS NULL AND l.first_human_action_at IS NULL
             AND l.pipeline_stage NOT IN ('LOST','NO_RESPONSE','NOT_QUALIFIED','CANCELLED','WON','JOB_COMPLETED','SCHEDULED','JOB_IN_PROGRESS')
             AND c.do_not_contact=0
             AND (l.rescue_alerted_at IS NULL OR l.rescue_alerted_at='')"""
    ).fetchone()["n"],
)
print(
    "rescue_ids_excluding_tests",
    con.execute(
        """SELECT COUNT(*) n FROM revenue_leads l
           JOIN revenue_customers c ON c.id=l.customer_id
           WHERE l.dismissed_at IS NULL AND l.first_human_action_at IS NULL
             AND l.pipeline_stage NOT IN ('LOST','NO_RESPONSE','NOT_QUALIFIED','CANCELLED','WON','JOB_COMPLETED','SCHEDULED','JOB_IN_PROGRESS')
             AND c.do_not_contact=0 AND COALESCE(l.is_test,0)=0
             AND (l.rescue_alerted_at IS NULL OR l.rescue_alerted_at='')"""
    ).fetchone()["n"],
)
print(
    "hot_including_tests",
    con.execute(
        """SELECT COUNT(*) n FROM revenue_leads l
           JOIN revenue_customers c ON c.id=l.customer_id
           WHERE l.temperature='HOT' AND l.pipeline_stage IN ('NEW','QUALIFIED')
             AND l.first_human_action_at IS NULL AND c.do_not_contact=0"""
    ).fetchone()["n"],
)
print(
    "hot_excluding_tests",
    con.execute(
        """SELECT COUNT(*) n FROM revenue_leads l
           JOIN revenue_customers c ON c.id=l.customer_id
           WHERE l.temperature='HOT' AND l.pipeline_stage IN ('NEW','QUALIFIED')
             AND l.first_human_action_at IS NULL AND c.do_not_contact=0 AND COALESCE(l.is_test,0)=0"""
    ).fetchone()["n"],
)
print(
    "recovery_open_test",
    con.execute("SELECT COUNT(*) n FROM revenue_jobs WHERE recovery_status='OPEN' AND is_test=1").fetchone()["n"],
)
print(
    "outbox_test_recovery",
    con.execute(
        """SELECT COUNT(*) n FROM automation_outbox
           WHERE event_type IN ('customer.service_recovery_requested','post_service.followup_due','sla.first_response','sla.escalation','lead.rescue_eligible')
             AND correlation_id IN (SELECT public_id FROM service_requests WHERE is_test=1
               UNION SELECT lead_id FROM revenue_leads WHERE is_test=1
               UNION SELECT job_id FROM revenue_jobs WHERE is_test=1)"""
    ).fetchone()["n"]
    if con.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='automation_outbox'").fetchone()
    else "no_outbox_table",
)

if feed:
    first = feed[0]
    print("=== FIRST_PIECE ===")
    print("id", first["public_id"])
    print("job", first["content_job_id"])
    print("overlay", first["overlay_text"])
    print("cta", first["cta"])
    print("scheduled_at", first["scheduled_at"])
    print("destination_url")
    print(first["destination_url"] or "")
    print("COPY_BEGIN")
    print(first["copy"] or "")
    print("COPY_END")
    job_row = con.execute(
        "SELECT selected_caption, status FROM content_jobs WHERE public_id=?",
        (first["content_job_id"],),
    ).fetchone()
    if job_row:
        print("job_status", job_row["status"])
        print("CAPTION_BEGIN")
        print(job_row["selected_caption"] or "")
        print("CAPTION_END")

con.close()

if secret and feed:
    print("=== media-url ===")
    st, body = homestead_post(
        "/api/internal/content/campaign-ops",
        {"action": "media-url", "publicId": feed[0]["content_job_id"]},
        secret,
    )
    print("media_http", st, "ok", body.get("ok"), "asset", body.get("assetId"), "cause", body.get("cause") or "")
    url = body.get("url") or ""
    print("signed_url_present", bool(url))
    print("signed_host", url.split("/api/content/media")[0] if "/api/content/media" in url else ("none" if not url else "other"))
    if url:
        req = urllib.request.Request(url, method="GET")
        try:
            with urllib.request.urlopen(req, timeout=25) as resp:
                data = resp.read()
                print("image_http", resp.status, "bytes", len(data), "ctype", resp.headers.get("Content-Type"))
        except urllib.error.HTTPError as exc:
            print("image_http", exc.code)

print("INSPECT_DONE")
