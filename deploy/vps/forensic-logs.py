#!/usr/bin/env python3
"""Read-only docker log scan for audit folio. No secrets, phones masked."""
import subprocess

folio = "HS-2026-000027"
keys = (
    folio,
    "ConciergeLeadCreated",
    "TelegramLeadAlert",
    "N8nNotification",
    "EmailNotification",
    "ConciergeOpenAiFailed",
    "ConciergeChatFailed",
)
try:
    out = subprocess.check_output(
        ["docker", "logs", "homestead_web", "--since", "2h"],
        stderr=subprocess.STDOUT,
        text=True,
        timeout=30,
    )
except Exception as exc:
    print("LOGS_FAIL", type(exc).__name__, str(exc)[:200])
    raise SystemExit(0)

hits = []
for line in out.splitlines():
    if any(k in line for k in keys):
        hits.append(line[:400])
print("LOG_HITS", len(hits))
for line in hits[-40:]:
    print(line)
