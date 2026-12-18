#!/usr/bin/env python3
import subprocess
keys = ("HS-2026-000028", "HA-32eea0ba", "AppointmentTelegramSent", "N8nNotification", "EmailNotification", "ConciergeLeadCreated")
try:
    out = subprocess.check_output(["docker", "logs", "homestead_web", "--since", "20m"], stderr=subprocess.STDOUT, text=True, timeout=30)
except Exception as exc:
    print("LOGS_FAIL", type(exc).__name__)
    raise SystemExit(0)
hits = [line[:350] for line in out.splitlines() if any(k in line for k in keys)]
print("HITS", len(hits))
for line in hits[-30:]:
    print(line)
