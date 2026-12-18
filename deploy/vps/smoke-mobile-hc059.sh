#!/bin/sh
set -e
set -a
. /opt/apps/homestead/deploy/vps/.env
set +a
python3 <<'PY'
import json, os, urllib.request
base="http://127.0.0.1:3091"
pw=os.environ["ADMIN_PASSWORD"]

def req(url, data=None, headers=None):
    h=dict(headers or {})
    body=None
    if data is not None:
        body=json.dumps(data).encode()
        h["content-type"]="application/json"
    r=urllib.request.Request(url, data=body, headers=h, method="POST" if body else "GET")
    with urllib.request.urlopen(r, timeout=60) as res:
        return res.status, json.loads(res.read().decode())

st, login = req(base+"/api/admin/login", {"password": pw}, {"X-Homestead-Client":"control-mobile"})
assert st==200 and login.get("session"), login
auth={"Authorization":"Bearer "+login["session"],"X-Homestead-Client":"control-mobile"}
_, home = req(base+"/api/admin/content/home", headers=auth)
_, job = req(base+"/api/admin/content/jobs/HC-2026-000059", headers=auth)
j=job.get("job") or job
print(json.dumps({
  "mobile_login": st,
  "home_ok": home.get("ok"),
  "job": {
    "status": j.get("status"),
    "approvedVersion": j.get("approvedVersion"),
    "publishImageReady": j.get("publishImageReady"),
    "processingPhase": j.get("processingPhase"),
    "branded": [j.get("brandedWidth"), j.get("brandedHeight")],
    "previewAssetId": j.get("previewAssetId"),
    "brandedAssetId": j.get("brandedAssetId"),
    "sameAssetForPreviewAndPublish": j.get("previewAssetId")==j.get("brandedAssetId"),
    "actions": j.get("actions"),
    "lastError": j.get("lastError") or "",
  }
}, ensure_ascii=False, indent=2))
PY
