#!/usr/bin/env python3
"""Repair CP-PENDING captions, skip pending test ops alerts, print one-piece preview. No live publish."""
import json
import sqlite3
import subprocess
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

DB = "/opt/apps/homestead/data/homestead.sqlite"
CAM = "CM-2026-000002"
PIECE = "CP-2026-000007"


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


print("CONTENT_DRY_RUN", env("CONTENT_DRY_RUN") or "EMPTY")
print("CONTENT_PUBLISH_ENABLED", env("CONTENT_PUBLISH_ENABLED") or "EMPTY")
if (env("CONTENT_DRY_RUN") or "true").lower() == "false":
    raise SystemExit("REFUSE CONTENT_DRY_RUN is false")

con = sqlite3.connect(DB)
con.row_factory = sqlite3.Row
print("=== outbox test ops ===")
rows = con.execute(
    """SELECT event_type, status, COUNT(*) n
       FROM automation_outbox
       WHERE event_type IN ('customer.service_recovery_requested','post_service.followup_due','sla.first_response','sla.escalation','lead.rescue_eligible')
         AND correlation_id IN (
           SELECT public_id FROM service_requests WHERE is_test=1
           UNION SELECT lead_id FROM revenue_leads WHERE is_test=1
           UNION SELECT job_id FROM revenue_jobs WHERE is_test=1
         )
       GROUP BY 1,2"""
).fetchall()
for row in rows:
    print(row["event_type"], row["status"], row["n"])
now = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
cur = con.execute(
    """UPDATE automation_outbox
       SET status='SKIPPED', last_error='is_test_excluded', updated_at=?, processing_until=NULL
       WHERE status IN ('PENDING','PROCESSING','FAILED')
         AND event_type IN ('customer.service_recovery_requested','post_service.followup_due','sla.first_response','sla.escalation','lead.rescue_eligible')
         AND correlation_id IN (
           SELECT public_id FROM service_requests WHERE is_test=1
           UNION SELECT lead_id FROM revenue_leads WHERE is_test=1
           UNION SELECT job_id FROM revenue_jobs WHERE is_test=1
         )""",
    (now,),
)
print("TEST_OUTBOX_SKIPPED", cur.rowcount)

print("=== repair CP-PENDING ===")
pieces = con.execute(
    "SELECT public_id, content_job_id, copy FROM campaign_pieces WHERE campaign_id=?",
    (CAM,),
).fetchall()
repaired = 0
for piece in pieces:
    pid = piece["public_id"]
    job = piece["content_job_id"] or ""
    changed = con.execute(
        """UPDATE campaign_pieces
           SET copy = replace(copy, 'CP-PENDING', ?),
               destination_url = replace(destination_url, 'CP-PENDING', ?),
               whatsapp_url = replace(whatsapp_url, 'CP-PENDING', ?),
               updated_at = ?
           WHERE public_id=? AND (
             copy LIKE '%CP-PENDING%' OR destination_url LIKE '%CP-PENDING%' OR whatsapp_url LIKE '%CP-PENDING%'
           )""",
        (pid, pid, pid, now, pid),
    ).rowcount
    if job:
        changed += con.execute(
            """UPDATE content_jobs
               SET selected_caption = replace(selected_caption, 'CP-PENDING', ?),
                   captions_json = replace(captions_json, 'CP-PENDING', ?),
                   updated_at = ?
               WHERE public_id=? AND (selected_caption LIKE '%CP-PENDING%' OR captions_json LIKE '%CP-PENDING%')""",
            (pid, pid, now, job),
        ).rowcount
        changed += con.execute(
            """UPDATE content_versions
               SET copy = replace(copy, 'CP-PENDING', ?)
               WHERE public_id=? AND copy LIKE '%CP-PENDING%'""",
            (pid, job),
        ).rowcount
    if changed:
        repaired += 1
        print("repaired", pid, "rows", changed)
print("PIECES_REPAIRED", repaired)
left = con.execute(
    "SELECT COUNT(*) n FROM campaign_pieces WHERE campaign_id=? AND (copy LIKE '%CP-PENDING%' OR destination_url LIKE '%CP-PENDING%')",
    (CAM,),
).fetchone()["n"]
print("PENDING_LEFT", left)
con.commit()
con.close()

secret = env("N8N_HOMESTEAD_WEBHOOK_SECRET")
print("=== preview-piece ===")
st, body = homestead_post(
    "/api/internal/content/campaign-ops",
    {"action": "preview-piece", "pieceId": PIECE, "source": "preview"},
    secret,
)
print("preview_http", st)
print("PREVIEW_JSON_BEGIN")
print(json.dumps(body, ensure_ascii=False, indent=2)[:8000])
print("PREVIEW_JSON_END")
print("PREVIEW_DONE")
