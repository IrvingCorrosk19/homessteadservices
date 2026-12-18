#!/usr/bin/env python3
"""Read-only n8n workflow list for Homestead. No secrets."""
import json
import subprocess

sql = """SELECT name, active, updated_at::text FROM workflow_entity WHERE name ILIKE 'HOMESTEAD%' ORDER BY name;"""
try:
    out = subprocess.check_output(
        ["docker", "exec", "n8n_postgres", "psql", "-U", "n8nuser", "-d", "n8n", "-t", "-A", "-F", "|", "-c", sql],
        text=True,
        stderr=subprocess.STDOUT,
        timeout=20,
    )
    print("=== N8N HOMESTEAD WORKFLOWS ===")
    for line in out.splitlines():
        if not line.strip():
            continue
        parts = line.split("|")
        if len(parts) >= 2:
            print(json.dumps({"name": parts[0], "active": parts[1], "updated": parts[2] if len(parts) > 2 else ""}))
        else:
            print(line)
except Exception as exc:
    print("N8N_QUERY_FAIL", type(exc).__name__, str(exc)[:200])
