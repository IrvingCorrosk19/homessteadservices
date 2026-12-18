#!/bin/sh
set -e
# Call reprocess_media for HC-2026-000059 via admin API (no approve/publish).
# Password read from preserved env; never printed.
set -a
. /opt/apps/homestead/deploy/vps/.env
set +a
PASS="${ADMIN_PASSWORD:-}"
if [ -z "$PASS" ]; then
  echo "missing_admin_password" >&2
  exit 2
fi
LOGIN=$(curl -sS -m 30 -X POST http://127.0.0.1:3091/api/admin/login \
  -H 'content-type: application/json' \
  -H 'X-Homestead-Client: control-mobile' \
  -d "{\"password\":$(python3 -c 'import json,os; print(json.dumps(os.environ["ADMIN_PASSWORD"]))')}")
SESSION=$(python3 - <<PY
import json,sys
j=json.loads('''$LOGIN''')
print(j.get("session") or "")
print(j.get("csrf") or "", file=sys.stderr)
PY
)
# Fix: can't embed LOGIN with quotes easily. Use python for whole flow.
python3 - <<'PY'
import json, os, urllib.request

def req(url, data=None, headers=None, method=None):
    h = headers or {}
    body = None
    if data is not None:
        body = json.dumps(data).encode()
        h = {**h, "content-type": "application/json"}
    r = urllib.request.Request(url, data=body, headers=h, method=method or ("POST" if body else "GET"))
    with urllib.request.urlopen(r, timeout=120) as res:
        return res.status, json.loads(res.read().decode())

base = "http://127.0.0.1:3091"
pw = os.environ["ADMIN_PASSWORD"]
st, login = req(base + "/api/admin/login", {"password": pw}, {"X-Homestead-Client": "control-mobile"})
assert st == 200 and login.get("session"), login
session = login["session"]
csrf = login["csrf"]
auth = {
    "Authorization": f"Bearer {session}",
    "X-Homestead-Client": "control-mobile",
    "X-CSRF-Token": csrf,
}
# before
st, before = req(base + "/api/admin/content/jobs/HC-2026-000059", headers=auth)
job = before.get("job") or before
print("BEFORE", json.dumps({
    "status": job.get("status"),
    "approvedVersion": job.get("approvedVersion"),
    "lastError": job.get("lastError"),
    "publishImageReady": job.get("publishImageReady"),
    "publishImageIssue": job.get("publishImageIssue"),
    "branded": [job.get("brandedWidth"), job.get("brandedHeight")],
    "original": [job.get("originalWidth"), job.get("originalHeight")],
    "previewAssetId": job.get("previewAssetId"),
    "brandedAssetId": job.get("brandedAssetId"),
    "actions": job.get("actions"),
}, ensure_ascii=False))

st, result = req(
    base + "/api/admin/content/jobs/HC-2026-000059/action",
    {
        "action": "reprocess_media",
        "version": job.get("version") or 1,
        "idempotencyKey": "reprocess-hc059-prod-20261003",
    },
    auth,
)
print("REPROCESS", json.dumps({
    "http": st,
    "ok": result.get("ok"),
    "error": result.get("error"),
    "invalidatedApproval": result.get("invalidatedApproval"),
}, ensure_ascii=False))
j2 = result.get("job") or {}
print("AFTER", json.dumps({
    "status": j2.get("status"),
    "approvedVersion": j2.get("approvedVersion"),
    "lastError": j2.get("lastError"),
    "publishImageReady": j2.get("publishImageReady"),
    "processingPhase": j2.get("processingPhase"),
    "branded": [j2.get("brandedWidth"), j2.get("brandedHeight")],
    "previewAssetId": j2.get("previewAssetId"),
    "brandedAssetId": j2.get("brandedAssetId"),
    "actions": j2.get("actions"),
}, ensure_ascii=False))

# download branded bytes for hash compare via media API
asset = j2.get("brandedAssetId") or j2.get("previewAssetId")
if asset:
    import hashlib
    r = urllib.request.Request(
        base + f"/api/admin/content/media?asset={asset}",
        headers={"Authorization": f"Bearer {session}", "X-Homestead-Client": "control-mobile"},
    )
    with urllib.request.urlopen(r, timeout=60) as res:
        data = res.read()
        ctype = res.headers.get("Content-Type")
    open("/tmp/hc059-branded-after.jpg", "wb").write(data)
    print("MEDIA", json.dumps({
        "assetId": asset,
        "bytes": len(data),
        "ctype": ctype,
        "sha16": hashlib.sha256(data).hexdigest()[:16],
        "path": "/tmp/hc059-branded-after.jpg",
    }))
PY
