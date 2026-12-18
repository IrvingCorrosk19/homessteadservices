import json
import urllib.request
from pathlib import Path

values = {}
for line in Path("/opt/apps/homestead/deploy/vps/.env").read_text(encoding="utf-8").splitlines():
    if not line or line.startswith("#") or "=" not in line:
        continue
    key, val = line.split("=", 1)
    values[key.strip()] = val.strip().strip('"')
token = values.get("TELEGRAM_BOT_TOKEN") or ""
expected = "https://n8n.autonomousflow.lat/webhook/homestead-content-studio"
req = urllib.request.Request(f"https://api.telegram.org/bot{token}/getWebhookInfo")
with urllib.request.urlopen(req, timeout=20) as res:
    data = json.loads(res.read().decode())
result = data.get("result") or {}
url = result.get("url") or ""
print("webhook_url", url)
print("match", url == expected)
print("pending", result.get("pending_update_count"))
print("last_error", result.get("last_error_message"))
print("last_error_date", result.get("last_error_date"))
