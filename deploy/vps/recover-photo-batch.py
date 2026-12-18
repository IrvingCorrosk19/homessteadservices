#!/usr/bin/env python3
"""Recover unpublished album extras. Does not publish. Does not print secrets."""
import json
import time
import urllib.request
from pathlib import Path

secret = ""
for line in Path("/opt/apps/homestead/deploy/vps/.env").read_text(encoding="utf-8", errors="replace").splitlines():
    if line.startswith("N8N_HOMESTEAD_WEBHOOK_SECRET="):
        secret = line.split("=", 1)[1].strip().strip('"').strip("'")
        break
if not secret:
    raise SystemExit("missing_internal_secret")
ts = str(int(time.time()))
body = json.dumps({"confirm": "RECOVER", "process": True, "source": "recover"}).encode()
req = urllib.request.Request(
    "http://127.0.0.1:3091/api/internal/content/photo-batch-recover",
    data=body,
    headers={
        "Content-Type": "application/json",
        "x-homestead-webhook-secret": secret,
        "x-homestead-timestamp": ts,
    },
    method="POST",
)
with urllib.request.urlopen(req, timeout=180) as response:
    payload = json.loads(response.read().decode())
print("ok", payload.get("ok"))
print("source", payload.get("source"))
print("published_skipped", ",".join(payload.get("published") or []))
print("recovered", ",".join(payload.get("recovered") or []))
print("missing", ",".join(payload.get("missing") or []) or "-")
print("processed", payload.get("processed"))
print("batchId", payload.get("batchId") or "-")
