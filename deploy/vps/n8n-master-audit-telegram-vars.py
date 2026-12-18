#!/usr/bin/env python3
"""Confirm Telegram vars exist. Never print secret values."""
import subprocess


def psql(sql):
    return subprocess.check_output(
        ["docker", "exec", "n8n_postgres", "psql", "-U", "n8nuser", "-d", "n8n", "-t", "-A", "-F", "|", "-c", sql],
        text=True,
    ).strip()


def env_flag(container, key):
    raw = subprocess.check_output(["docker", "exec", container, "printenv", key], text=True, stderr=subprocess.DEVNULL).strip()
    return "SET" if raw else "EMPTY", len(raw)


print("=== N8N VARIABLES (length only) ===")
print(psql("""
SELECT key,
       CASE WHEN value IS NULL OR value = '' THEN 'EMPTY' ELSE 'SET' END,
       COALESCE(length(value), 0)
FROM variables
WHERE key IN ('TELEGRAM_BOT_TOKEN','HOMESTEAD_TELEGRAM_CHAT_ID','TELEGRAM_WEBHOOK_SECRET','HOMESTEAD_WEBHOOK_SECRET')
ORDER BY key;
"""))

print("=== HOMESTEAD CONTAINER ===")
for key in (
    "TELEGRAM_BOT_TOKEN",
    "HOMESTEAD_TELEGRAM_CHAT_ID",
    "HOMESTEAD_TELEGRAM_ADMIN_CHAT_IDS",
    "TELEGRAM_WEBHOOK_SECRET",
):
    try:
        status, n = env_flag("homestead_web", key)
        print(f"{key} {status} len={n}")
    except subprocess.CalledProcessError:
        print(f"{key} MISSING")
