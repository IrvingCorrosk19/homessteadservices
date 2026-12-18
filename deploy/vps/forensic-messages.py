#!/usr/bin/env python3
"""Sanitized messages + n8n containers. Read-only."""
import json
import sqlite3
import subprocess

DB = "/opt/apps/homestead/data/homestead.sqlite"
FOLIO = "HS-2026-000027"
conn = sqlite3.connect(DB)
conn.row_factory = sqlite3.Row
rows = conn.execute(
    "SELECT public_id, channel, status, subject, substr(body,1,80) body FROM service_request_messages WHERE public_id=? ORDER BY id",
    (FOLIO,),
).fetchall()
print("MESSAGES_027", [dict(r) for r in rows])
email_n = conn.execute(
    "SELECT COUNT(*) FROM service_request_messages WHERE public_id=? AND channel='EMAIL'",
    (FOLIO,),
).fetchone()[0]
print("EMAIL_MESSAGES_027", email_n)
tg_n = conn.execute(
    "SELECT COUNT(*) FROM service_request_messages WHERE public_id=? AND channel='TELEGRAM'",
    (FOLIO,),
).fetchone()[0]
print("TELEGRAM_MESSAGES_027", tg_n)
form_tg = conn.execute(
    """SELECT m.public_id, m.status FROM service_request_messages m
       JOIN service_requests s ON s.public_id = m.public_id
       WHERE m.channel='TELEGRAM' AND s.message NOT LIKE '%Asistente web Homestead%'
       ORDER BY m.id DESC LIMIT 5"""
).fetchall()
print("FORM_TELEGRAM_SAMPLES", [dict(r) for r in form_tg])
chat_tg = conn.execute(
    """SELECT m.public_id, m.status FROM service_request_messages m
       JOIN service_requests s ON s.public_id = m.public_id
       WHERE m.channel='TELEGRAM' AND s.message LIKE '%Asistente web Homestead%'
       ORDER BY m.id DESC LIMIT 5"""
).fetchall()
print("CHAT_TELEGRAM_SAMPLES", [dict(r) for r in chat_tg])
conn.close()

print("=== DOCKER NAMES ===")
try:
    out = subprocess.check_output(["docker", "ps", "--format", "{{.Names}}\t{{.Image}}"], text=True, timeout=15)
    for line in out.splitlines():
        low = line.lower()
        if "n8n" in low or "homestead" in low or "postgres" in low:
            print(line)
except Exception as exc:
    print("DOCKER_PS_FAIL", type(exc).__name__)
