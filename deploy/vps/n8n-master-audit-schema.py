#!/usr/bin/env python3
"""Schema probe + full workflow inventory for n8n 2.3. Read-only."""
import json
import subprocess


def psql(sql, timeout=45):
    try:
        return subprocess.check_output(
            ["docker", "exec", "n8n_postgres", "psql", "-U", "n8nuser", "-d", "n8n", "-t", "-A", "-F", "\t", "-c", sql],
            text=True,
            stderr=subprocess.STDOUT,
            timeout=timeout,
        ).strip()
    except subprocess.CalledProcessError as exc:
        return f"ERR:{exc.output[-800:]}"


print("=== COLUMNS workflow_entity ===")
print(psql("SELECT column_name, data_type FROM information_schema.columns WHERE table_name='workflow_entity' ORDER BY ordinal_position;"))
print("=== COLUMNS workflow_history ===")
print(psql("SELECT column_name, data_type FROM information_schema.columns WHERE table_name='workflow_history' ORDER BY ordinal_position;"))
print("=== COLUMNS variables ===")
print(psql("SELECT column_name FROM information_schema.columns WHERE table_name='variables' ORDER BY 1;"))
print("=== COLUMNS credentials_entity ===")
print(psql("SELECT column_name FROM information_schema.columns WHERE table_name='credentials_entity' ORDER BY 1;"))
print("=== COLUMNS execution_entity ===")
print(psql("SELECT column_name FROM information_schema.columns WHERE table_name='execution_entity' ORDER BY 1;"))
print("=== COLUMNS webhook_entity ===")
print(psql("SELECT column_name FROM information_schema.columns WHERE table_name='webhook_entity' ORDER BY 1;"))
print("=== COLUMNS folder ===")
print(psql("SELECT column_name FROM information_schema.columns WHERE table_name='folder' ORDER BY 1;"))
print("=== SETTINGS keys ===")
print(psql("SELECT key FROM settings ORDER BY 1;"))
print("=== VARIABLE keys ===")
print(psql("SELECT key FROM variables ORDER BY 1;"))
print("=== WORKFLOWS raw ===")
print(psql("SELECT id, name, active FROM workflow_entity ORDER BY name;"))
