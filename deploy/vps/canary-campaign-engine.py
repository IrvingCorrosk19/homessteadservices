#!/usr/bin/env python3
"""Deployed campaign-engine canary. Never prints secrets, phones, or Telegram ids."""
import json
import sqlite3
import subprocess
import time
import urllib.error
import urllib.request
from datetime import datetime
from zoneinfo import ZoneInfo

DB = "/opt/apps/homestead/data/homestead.sqlite"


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


def homestead_post(path, payload, secret, timeout=180):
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


def http_get(url):
    req = urllib.request.Request(url, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            data = resp.read()
            return resp.status, data, dict(resp.headers)
    except urllib.error.HTTPError as exc:
        return exc.code, b"", {}


print("=== flags ===")
print("CONTENT_DRY_RUN", env("CONTENT_DRY_RUN") or "EMPTY")
print("CONTENT_MODE", env("CONTENT_MODE") or "EMPTY")
print("CONTENT_PUBLISH_ENABLED", env("CONTENT_PUBLISH_ENABLED") or "EMPTY")
print("META_PAGE_ACCESS_TOKEN", "SET" if env("META_PAGE_ACCESS_TOKEN") else "EMPTY")
print("FACEBOOK_PAGE_ID", "SET" if env("FACEBOOK_PAGE_ID") else "EMPTY")
print("INSTAGRAM_ACCOUNT_ID", "SET" if env("INSTAGRAM_ACCOUNT_ID") else "EMPTY")
print("OPENAI_API_KEY", "SET" if env("OPENAI_API_KEY") else "EMPTY")
secret = env("N8N_HOMESTEAD_WEBHOOK_SECRET")
print("HOMESTEAD_SECRET", "SET" if secret else "EMPTY")

print("=== n8n homestead workflows ===")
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
            "SELECT id||'|'||name||'|'||active FROM workflow_entity WHERE name ILIKE '%HOMESTEAD%' ORDER BY name;",
        ]
    )
)
nodes = sh(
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
        "SELECT nodes::text FROM workflow_entity WHERE id='nGiCm9Yt3PzPzDP9';",
    ]
)
print("scheduler_has_norm", "Normalizar respuesta" in nodes)
print("scheduler_has_alert", "Avisar fallo Homestead" in nodes)

print("=== guard live_once ===")
st, body = homestead_post("/api/internal/content/campaign-ops", {"action": "guard"}, secret)
print("guard_http", st, "ok", body.get("ok"), "dryRun", body.get("dryRun"), "liveOnceCleared", body.get("liveOnceCleared"))
if st == 404:
    raise SystemExit("CAMPAIGN_OPS_ROUTE_MISSING")

print("=== meta-status readonly ===")
st, meta_body = homestead_post("/api/internal/content/meta-status", {"event": "meta.inspect"}, secret)
meta = meta_body.get("meta") or {}
print(
    "meta_summary",
    {
        "http": st,
        "tokenConfigured": meta.get("tokenConfigured"),
        "facebookPageId": meta.get("facebookPageId"),
        "instagramAccountId": meta.get("instagramAccountId"),
        "page": meta.get("page"),
        "instagram": meta.get("instagram"),
        "graphVersion": meta.get("graphVersion"),
    },
)

print("=== create campaign ===")
st, created = homestead_post("/api/internal/content/campaign-ops", {"action": "create", "days": 7}, secret, timeout=240)
print("create_http", st, "ok", created.get("ok"), "campaign", created.get("campaignId"), "pieces", len(created.get("pieceIds") or []), "days", created.get("scheduledDays"), "budget", created.get("maxGeneration"))
print("schedule_note_has_limit", "36" in str(created.get("scheduleNote") or "") or "separación" in str(created.get("scheduleNote") or "").lower())
campaign_id = created.get("campaignId")
piece_ids = created.get("pieceIds") or []
job_ids = created.get("jobIds") or []
if not campaign_id or len(piece_ids) != 5:
    raise SystemExit("CREATE_FAILED")

print("=== approve v1 ===")
st, approved = homestead_post("/api/internal/content/campaign-ops", {"action": "approve", "campaignId": campaign_id}, secret)
manifest = approved.get("manifest") or []
print("approve_http", st, "ok", approved.get("ok"), "manifest_n", len(manifest), "versions", sorted({row.get("version") for row in manifest}))

print("=== edit invalidates ===")
st, edited = homestead_post(
    "/api/internal/content/campaign-ops",
    {
        "action": "edit",
        "pieceId": piece_ids[0],
        "copy": "Homestead evalúa tu puerta para una cerradura digital. Solicita la revisión. Sin precios ni garantías inventadas.\n\nAjuste canario.",
    },
    secret,
)
print("edit_http", st, "ok", edited.get("ok"), "invalidated", edited.get("invalidated"), "version", (edited.get("piece") or {}).get("version"))

print("=== stale job not publishable as approved ===")
st, report = homestead_post("/api/internal/content/campaign-ops", {"action": "report", "campaignId": campaign_id}, secret)
pieces = (report.get("pieces") or [])
first = next((row for row in pieces if row.get("id") == piece_ids[0]), {})
print("piece0_version", first.get("version"), "approvedVersion", first.get("approvedVersion"), "status", first.get("status"))
hours_ok = True
for row in pieces:
    iso = row.get("scheduledAt")
    if not iso:
        if row.get("id") in piece_ids:
            hours_ok = False
        continue
    local = datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone(ZoneInfo("America/Panama"))
    print("slot", row.get("id"), local.strftime("%Y-%m-%d %H:%M %Z"), "wd", local.isoweekday(), "hour", local.hour)
    if local.hour < 18 or local.hour > 20 or local.isoweekday() == 7:
        hours_ok = False
print("panama_windows_ok", hours_ok)

print("=== re-approve after edit ===")
st, approved2 = homestead_post("/api/internal/content/campaign-ops", {"action": "approve", "campaignId": campaign_id}, secret)
print("reapprove_ok", approved2.get("ok"))

print("=== publish-sim job1 sequential retry ===")
st, pub = homestead_post("/api/internal/content/campaign-ops", {"action": "publish-sim", "publicId": job_ids[1]}, secret, timeout=180)
first_pub = pub.get("first") or {}
second_pub = pub.get("second") or {}
print(
    "sim1_ok",
    first_pub.get("ok"),
    "sim1_dry",
    first_pub.get("dryRun"),
    "sim2_ok",
    second_pub.get("ok"),
    "sim2_cause",
    second_pub.get("cause") or "results",
    "sim2_outcomes",
    [r.get("outcome") for r in (second_pub.get("results") or [])],
)
print("sim1_results", [{"p": r.get("platform"), "o": r.get("outcome")} for r in (first_pub.get("results") or [])])

print("=== publish-concurrent job2 ===")
st, conc = homestead_post("/api/internal/content/campaign-ops", {"action": "publish-concurrent", "publicId": job_ids[2]}, secret, timeout=180)
a, b = conc.get("a") or {}, conc.get("b") or {}
causes = {a.get("cause"), b.get("cause"), None}
print("concurrent_ok_pair", a.get("ok"), b.get("ok"), "locked_seen", "locked" in (a.get("cause"), b.get("cause")))

print("=== pause then publish job3 ===")
st, paused = homestead_post("/api/internal/content/campaign-ops", {"action": "pause", "campaignId": campaign_id}, secret)
print("pause_ok", paused.get("ok"))
st, blocked = homestead_post("/api/internal/content/campaign-ops", {"action": "publish-sim", "publicId": job_ids[3]}, secret)
print(
    "paused_first_ok",
    (blocked.get("first") or {}).get("ok"),
    "paused_first_cause",
    (blocked.get("first") or {}).get("cause"),
)

print("=== signed media HTTPS ===")
st, media = homestead_post("/api/internal/content/campaign-ops", {"action": "media-url", "publicId": job_ids[1]}, secret)
url = media.get("url") or ""
print("media_url_built", bool(url), "https", url.startswith("https://homestead.lat/api/content/media"))
code, data, headers = http_get(url) if url else (0, b"", {})
print("media_ok_http", code, "bytes", len(data), "jpeg", data[:3] == b"\xff\xd8\xff", "ctype", headers.get("Content-Type"))
if url:
    bad = url[:-4] + "abcd"
    code_bad, _, _ = http_get(bad)
    print("media_bad_sig", code_bad)
    expired = url.replace("exp=", "exp=1&x=")
    # build expired token using python hmac like verify-content-live if needed
    import hashlib, hmac, urllib.parse
    parsed = urllib.parse.urlparse(url)
    q = urllib.parse.parse_qs(parsed.query)
    folio = q.get("id", [""])[0]
    asset = q.get("asset", [""])[0]
    sign_secret = env("CONTENT_MEDIA_SIGNING_SECRET") or secret
    exp = str(int(time.time()) - 120)
    sig = hmac.new(sign_secret.encode(), f"content-media.{folio}.{asset}.{exp}".encode(), hashlib.sha256).hexdigest()
    eurl = f"https://homestead.lat/api/content/media?id={folio}&asset={asset}&exp={exp}&sig={sig}"
    code_exp, _, _ = http_get(eurl)
    print("media_expired", code_exp)

print("=== click + test request attribution ===")
click_url = f"https://homestead.lat/api/r/{campaign_id}.{piece_ids[2]}.web"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


click_opener = urllib.request.build_opener(NoRedirect)
try:
    click_opener.open(urllib.request.Request(click_url, method="GET"), timeout=20)
    click_code = 200
    loc = ""
except urllib.error.HTTPError as exc:
    click_code = exc.code
    loc = exc.headers.get("Location") or ""
print("click_http", click_code, "has_utm", "utm_campaign=" in loc, "has_hs_ref", "hs_ref=" in loc)

boundary = "----HomesteadCanary"
parts = []
fields = {
    "name": "Canary Campaña",
    "phone": "60001111",
    "email": "campaign-canary@example.com",
    "property": "apartment",
    "service": "locksmith",
    "intent": "lock_repair",
    "message": "CAMPAIGN-ENGINE-TEST solicitud de cerrajería con origen de campaña.",
    "utm_campaign": campaign_id,
    "utm_content": piece_ids[2],
    "hs_ref": f"{campaign_id}.{piece_ids[2]}",
    "hs_test": "1",
    "website": "",
}
body_bytes = b""
for key, value in fields.items():
    body_bytes += (
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"{key}\"\r\n\r\n{value}\r\n"
    ).encode()
body_bytes += f"--{boundary}--\r\n".encode()
form_req = urllib.request.Request(
    "https://homestead.lat/api/contact",
    data=body_bytes,
    method="POST",
    headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
)
try:
    with urllib.request.urlopen(form_req, timeout=40) as resp:
        form_json = json.loads(resp.read().decode() or "{}")
        form_http = resp.status
except urllib.error.HTTPError as exc:
    form_http = exc.code
    raw = exc.read().decode() if exc.fp else ""
    try:
        form_json = json.loads(raw) if raw else {}
    except json.JSONDecodeError:
        form_json = {"raw": raw[:120]}
print("form_http", form_http, "ok", form_json.get("ok"), "test", form_json.get("test"), "has_request", bool(form_json.get("requestId")))
if form_json.get("requestId"):
    con = sqlite3.connect(DB)
    print(
        "attributed_request",
        con.execute(
            "SELECT campaign_public_id, piece_public_id, is_test FROM service_requests WHERE public_id=?",
            (form_json["requestId"],),
        ).fetchone(),
    )
    con.close()

organic = dict(fields)
organic.update(
    {
        "name": "Canary Organico",
        "phone": "66771122",
        "email": "organic-canary@example.com",
        "service": "plumbing",
        "intent": "",
        "message": "CAMPAIGN-ENGINE-TEST fuga en el lavamanos, sin referencia de campaña.",
        "utm_campaign": "",
        "utm_content": "",
        "hs_ref": "",
        "hs_test": "1",
    }
)
body_bytes = b""
for key, value in organic.items():
    body_bytes += (
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"{key}\"\r\n\r\n{value}\r\n"
    ).encode()
body_bytes += f"--{boundary}--\r\n".encode()
form_req = urllib.request.Request(
    "https://homestead.lat/api/contact",
    data=body_bytes,
    method="POST",
    headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
)
try:
    with urllib.request.urlopen(form_req, timeout=40) as resp:
        org_json = json.loads(resp.read().decode() or "{}")
        org_http = resp.status
except urllib.error.HTTPError as exc:
    org_http = exc.code
    org_json = {}
print("organic_http", org_http, "ok", org_json.get("ok"))
if org_json.get("requestId"):
    con = sqlite3.connect(DB)
    print(
        "organic_request",
        con.execute(
            "SELECT campaign_public_id, is_test, service FROM service_requests WHERE public_id=?",
            (org_json["requestId"],),
        ).fetchone(),
    )
    con.close()

print("=== report excludes tests ===")
st, report2 = homestead_post("/api/internal/content/campaign-ops", {"action": "report", "campaignId": campaign_id}, secret)
live = (report2.get("live") or {}).get("homestead") or {}
with_tests = (report2.get("withTests") or {}).get("homestead") or {}
print(
    "requests_live",
    (live.get("requests") or {}).get("value"),
    "requests_with_tests",
    (with_tests.get("requests") or {}).get("value"),
    "meta_reach_available",
    ((report2.get("live") or {}).get("meta") or {}).get("reach", {}).get("available"),
    "roi",
    (live.get("roi") or "")[:80],
)

print("=== cancel keeps history ===")
st, cancelled = homestead_post("/api/internal/content/campaign-ops", {"action": "cancel", "campaignId": campaign_id}, secret)
print("cancel_ok", cancelled.get("ok"))
con = sqlite3.connect(DB)
print("campaign_row", con.execute("SELECT status, is_test FROM campaigns WHERE public_id=?", (campaign_id,)).fetchone())
print("live_once_remaining", con.execute("SELECT COUNT(*) FROM content_jobs WHERE live_once=1").fetchone()[0])
pubs = con.execute(
    "SELECT platform, status, dry_run FROM content_publications WHERE public_id=? ORDER BY platform",
    (job_ids[1],),
).fetchall()
print("publications_job1", pubs)
print("requests_total", con.execute("SELECT COUNT(*) FROM service_requests").fetchone()[0])
print("test_requests", con.execute("SELECT COUNT(*) FROM service_requests WHERE is_test=1").fetchone()[0])
con.close()

print("=== contact form still up ===")
code, _, _ = http_get("https://homestead.lat/contact")
print("contact_page", code)
code, _, _ = http_get("https://homestead.lat/api/health")
print("health", code)

print("=== review campaign for Telegram (not auto-approved) ===")
st, review = homestead_post("/api/internal/content/campaign-ops", {"action": "create-review", "days": 7}, secret, timeout=240)
print(
    "review_http",
    st,
    "ok",
    review.get("ok"),
    "campaign",
    review.get("campaignId"),
    "status",
    review.get("status"),
    "notified",
    review.get("notified"),
    "notifyError",
    review.get("notifyError") or "",
    "days",
    review.get("scheduledDays"),
)
print("REVIEW_CAMPAIGN_ID", review.get("campaignId") or "")

print("CAMPAIGN_CANARY_DONE")
