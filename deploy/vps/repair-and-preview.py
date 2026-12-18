#!/usr/bin/env python3
import json
import subprocess
import time
import urllib.error
import urllib.request

CAM = "CM-2026-000002"
PIECE = "CP-2026-000007"


def env(key):
    return subprocess.check_output(
        ["docker", "exec", "homestead_web", "printenv", key],
        text=True,
        stderr=subprocess.DEVNULL,
    ).strip()


def homestead_post(payload, timeout=120):
    secret = env("N8N_HOMESTEAD_WEBHOOK_SECRET")
    ts = str(int(time.time()))
    body = json.dumps(payload).encode()
    req = urllib.request.Request(
        "http://127.0.0.1:3091/api/internal/content/campaign-ops",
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


print("CONTENT_DRY_RUN", env("CONTENT_DRY_RUN"))
if env("CONTENT_DRY_RUN").lower() == "false":
    raise SystemExit("REFUSE")
try:
    print(
        "fonts",
        subprocess.check_output(
            ["docker", "exec", "homestead_web", "fc-list", ":family=DejaVuSans"],
            text=True,
            stderr=subprocess.STDOUT,
        )[:240],
    )
except Exception as exc:
    print("fonts_check", type(exc).__name__)
st, repair = homestead_post({"action": "repair-feed", "campaignId": CAM})
print("repair_http", st, "ok", repair.get("ok"))
print("repair_results", json.dumps(repair.get("results") or repair, ensure_ascii=False)[:800])
st, preview = homestead_post({"action": "preview-piece", "pieceId": PIECE, "source": "preview"})
print("preview_http", st)
print("jobStatus", preview.get("jobStatus"), "liveOnce", preview.get("liveOnce"), "dryRun", preview.get("dryRun"))
print("claimsOk", preview.get("claimsOk"))
print("image_url", (preview.get("image") or {}).get("url", "")[:180])
url = (preview.get("image") or {}).get("url") or ""
if url:
    req = urllib.request.Request(url, method="GET")
    with urllib.request.urlopen(req, timeout=25) as resp:
        print("image_http", resp.status, "bytes", len(resp.read()), "ctype", resp.headers.get("Content-Type"))
print("PREVIEW_JSON_BEGIN")
print(json.dumps(preview, ensure_ascii=False, indent=2)[:7000])
print("PREVIEW_JSON_END")
