import json
import subprocess
from pathlib import Path

text = subprocess.check_output(
    ["docker", "logs", "--tail", "200", "homestead_web"],
    text=True,
    stderr=subprocess.STDOUT,
)
for line in text.splitlines():
    if any(k in line for k in (
        "HS-2026-000032",
        "Automation",
        "EmailNotification",
        "N8nNotification",
        "TelegramWebhook",
        "ServiceRequestCreated",
    )):
        try:
            obj = json.loads(line)
            event = obj.get("event")
            rid = obj.get("requestId") or obj.get("correlationId") or obj.get("eventId")
            print(event, rid, obj.get("stage") or obj.get("cause") or obj.get("httpStatus") or obj.get("durationMs") or "")
        except Exception:
            print(line[:180])
