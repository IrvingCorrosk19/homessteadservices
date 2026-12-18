#!/usr/bin/env python3
"""Wave C detail dump + optional followup force for job A. No secrets."""
import json
import sqlite3
import time
import urllib.request
from pathlib import Path

DB = "/opt/apps/homestead/data/homestead.sqlite"
ENV = "/opt/apps/homestead/deploy/vps/.env"
BASE = "http://127.0.0.1:3091"


def env_map():
    values = {}
    for line in Path(ENV).read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        values[key.strip()] = val.strip().strip('"')
    return values


def post(path, payload, secret):
    raw = json.dumps(payload).encode()
    req = urllib.request.Request(
        BASE + path,
        data=raw,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "X-Homestead-Timestamp": str(int(time.time())),
            "X-Homestead-Webhook-Secret": secret,
        },
    )
    with urllib.request.urlopen(req, timeout=40) as res:
        return res.status, json.loads(res.read().decode() or "{}")


def get(path, secret):
    req = urllib.request.Request(BASE + path, method="GET")
    req.add_header("X-Homestead-Timestamp", str(int(time.time())))
    req.add_header("X-Homestead-Webhook-Secret", secret)
    req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, timeout=20) as res:
        return res.status, json.loads(res.read().decode() or "{}")


secret = env_map().get("N8N_HOMESTEAD_WEBHOOK_SECRET") or ""
con = sqlite3.connect(DB)
con.row_factory = sqlite3.Row

print("JOBS")
for row in con.execute(
    "SELECT job_id, status, lead_id, appointment_id, customer_id, is_test, followup_status, satisfaction_response, recovery_status, photo_count, source_content_id, recommended_next_service_at, completed_at FROM revenue_jobs ORDER BY job_id"
):
    print(dict(row))

print("OUTBOX_WAVE_C")
for row in con.execute(
    """SELECT event_type, idempotency_key, status, attempts, next_attempt_at, last_error
       FROM automation_outbox
       WHERE event_type IN ('job.completed','post_service.followup_due','customer.service_recovery_requested','review.request_due','job.content.candidate')
       ORDER BY created_at"""
):
    print(dict(row))

print("CONTENT")
for row in con.execute(
    "SELECT public_id, status, source_job_id, content_type FROM content_jobs WHERE source_job_id != '' OR public_id LIKE 'HC-%' ORDER BY created_at DESC LIMIT 8"
):
    print(dict(row))

print("PHOTOS")
for row in con.execute("SELECT job_id, original_relpath, marketing_usage_approved FROM job_photos"):
    print(dict(row))

print("RESCUE")
print(dict(con.execute(
    "SELECT lead_id, rescued_to_booking, pipeline_stage FROM revenue_leads WHERE rescued_to_booking=1 ORDER BY updated_at DESC LIMIT 1"
).fetchone()))

print("APPT_RESCUE")
print([dict(r) for r in con.execute(
    "SELECT appointment_id, lead_id, date, start_time, status FROM revenue_appointments WHERE lead_id IN (SELECT lead_id FROM revenue_leads WHERE rescued_to_booking=1)"
)])

print("MAINTENANCE")
print([dict(r) for r in con.execute("SELECT opportunity_id, lead_id, service, status, eligible_at FROM revenue_maintenance ORDER BY created_at DESC LIMIT 5")])

print("AUDIT_JOB")
print([dict(r) for r in con.execute(
    "SELECT action, entity_id, detail FROM ops_audit WHERE entity_type='job' ORDER BY id DESC LIMIT 12"
)])

print("METRICS_SQL")
print("completed", con.execute("SELECT COUNT(*) FROM revenue_jobs WHERE status='COMPLETED'").fetchone()[0])
print("positive", con.execute("SELECT COUNT(*) FROM revenue_jobs WHERE satisfaction_response IN ('EXCELLENT','GOOD')").fetchone()[0])
print("needs_help", con.execute("SELECT COUNT(*) FROM revenue_jobs WHERE satisfaction_response='NEEDS_HELP'").fetchone()[0])
print("review_requested", con.execute("SELECT COUNT(*) FROM revenue_jobs WHERE review_requested_at IS NOT NULL AND review_requested_at != ''").fetchone()[0])
print("content_linked", con.execute("SELECT COUNT(*) FROM revenue_jobs WHERE source_content_id LIKE 'HC-%'").fetchone()[0])
print("active_test", con.execute("SELECT COUNT(*) FROM revenue_jobs WHERE is_test=1 AND status IN ('SCHEDULED','IN_PROGRESS')").fetchone()[0])
print("active_live", con.execute("SELECT COUNT(*) FROM revenue_jobs WHERE is_test=0 AND status IN ('SCHEDULED','IN_PROGRESS')").fetchone()[0])
print("recovery_open_live", con.execute("SELECT COUNT(*) FROM revenue_jobs WHERE is_test=0 AND recovery_status='OPEN'").fetchone()[0])
print("followup_pending_live", con.execute("SELECT COUNT(*) FROM revenue_jobs WHERE is_test=0 AND followup_status IN ('PENDING','FAILED')").fetchone()[0])

# Force due followup for unanswered completed test job A
job_a = "HJ-2026-000001"
con.execute(
    "UPDATE automation_outbox SET next_attempt_at = ?, status='PENDING' WHERE idempotency_key LIKE ? AND status != 'FAILED'",
    (time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime()), f"post_service.followup_due:{job_a}:%"),
)
con.commit()
print("FORCED_FOLLOWUP", job_a)
con.close()

status, tick = post("/api/internal/ops/action", {"action": "tick"}, secret)
print("TICK", status, {k: tick.get(k) for k in ("ok", "drain", "ops") if k in tick})

status, summary = get("/api/internal/ops/summary", secret)
print("SUMMARY", status, json.dumps(summary.get("summary"), ensure_ascii=False))
print("JOB_METRICS", json.dumps(summary.get("jobs"), ensure_ascii=False))
print("WAVE_C_FAILED", summary.get("waveCOutboxFailed"))

status, jobs = get("/api/internal/ops/lists?kind=jobs&test=1", secret)
print("JOBS_LIST_TEST", status, jobs.get("rows"))
status, jobs_live = get("/api/internal/ops/lists?kind=jobs", secret)
print("JOBS_LIST_LIVE", status, jobs_live.get("rows"))

con = sqlite3.connect(DB)
con.row_factory = sqlite3.Row
print("FOLLOWUP_AFTER")
print(dict(con.execute(
    "SELECT job_id, followup_status, followup_sent_at, satisfaction_response FROM revenue_jobs WHERE job_id=?",
    (job_a,),
).fetchone()))
print("FOLLOWUP_OUTBOX")
print(dict(con.execute(
    "SELECT idempotency_key, status, attempts, last_error FROM automation_outbox WHERE idempotency_key LIKE ?",
    (f"post_service.followup_due:{job_a}:%",),
).fetchone()))
print("SQLITE_INTEGRITY", con.execute("PRAGMA integrity_check").fetchone()[0])
con.close()
