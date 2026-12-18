#!/usr/bin/env python3
"""Authorized live-once publish for HC-2026-000024. Never prints tokens."""
import json
import sqlite3
import subprocess
import time
import urllib.error
import urllib.request

JOB = "HC-2026-000024"
PIECE = "CP-2026-000007"
CAM = "CM-2026-000002"


def env(key):
    try:
        return subprocess.check_output(
            ["docker", "exec", "homestead_web", "printenv", key],
            text=True,
            stderr=subprocess.DEVNULL,
        ).strip()
    except subprocess.CalledProcessError:
        return ""


def homestead_post(path, payload, timeout=180):
    secret = env("N8N_HOMESTEAD_WEBHOOK_SECRET")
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
            parsed = {"raw": raw[:240]}
        return exc.code, parsed


print("CONTENT_DRY_RUN", env("CONTENT_DRY_RUN") or "EMPTY")
print("CONTENT_MODE", env("CONTENT_MODE") or "EMPTY")
print("CONTENT_PUBLISH_ENABLED", env("CONTENT_PUBLISH_ENABLED") or "EMPTY")
con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
con.row_factory = sqlite3.Row
job = con.execute(
    "SELECT public_id, status, approved_version, live_once, campaign_public_id FROM content_jobs WHERE public_id=?",
    (JOB,),
).fetchone()
piece = con.execute(
    "SELECT public_id, status, version, approved_version, copy FROM campaign_pieces WHERE public_id=?",
    (PIECE,),
).fetchone()
print("job", dict(job) if job else None)
print("piece", {k: piece[k] for k in ["public_id", "status", "version", "approved_version"]} if piece else None)
copy = (piece["copy"] if piece else "") or ""
for needle in ("precio", "garant", "24/7", "testimonio", "descuento"):
    if needle in copy.lower():
        raise SystemExit(f"REFUSE_CLAIM {needle}")
if not job or job["status"] not in ("SCHEDULED", "APPROVED", "NEEDS_REVIEW"):
    raise SystemExit("REFUSE_JOB_STATUS")
if not piece or piece["version"] != piece["approved_version"]:
    raise SystemExit("REFUSE_STALE_VERSION")
if job["campaign_public_id"] != CAM:
    raise SystemExit("REFUSE_CAMPAIGN")
con.close()

print("=== LIVE_PUBLISH ===")
st, body = homestead_post(
    "/api/internal/content/publish-live",
    {"action": "publish-live", "publicId": JOB, "confirm": "LIVE", "source": "live"},
    timeout=180,
)
print("http", st)
print(json.dumps(body, ensure_ascii=False, indent=2)[:4000])

con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
con.row_factory = sqlite3.Row
print("=== after ===")
print("job", dict(con.execute("SELECT public_id, status, live_once, last_error FROM content_jobs WHERE public_id=?", (JOB,)).fetchone()))
print("publications")
for row in con.execute(
    """SELECT platform, dry_run, status, substr(external_post_id,1,48) ext, permalink
       FROM content_publications WHERE public_id=? ORDER BY id""",
    (JOB,),
):
    print(dict(row))
con.close()
print("LIVE_PUBLISH_DONE")
