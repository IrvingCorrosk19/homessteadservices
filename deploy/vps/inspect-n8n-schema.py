#!/usr/bin/env python3
"""Inspect n8n workflow_entity columns and scheduler node names. No secrets."""
import json
import subprocess

def psql(sql: str) -> str:
    return subprocess.check_output(
        ["docker", "exec", "n8n_postgres", "psql", "-U", "n8nuser", "-d", "n8n", "-At", "-c", sql],
        text=True,
    ).strip()

print("N8N_VERSION", subprocess.check_output(["docker", "exec", "-u", "node", "n8n_n8n", "n8n", "--version"], text=True).strip())
print("COLUMNS")
print(psql("SELECT column_name||'|'||data_type FROM information_schema.columns WHERE table_name='workflow_entity' ORDER BY ordinal_position;"))
print("SCHEDULER_NODE_NAMES")
raw = psql("SELECT nodes FROM workflow_entity WHERE id='nGiCm9Yt3PzPzDP9';")
try:
    nodes = json.loads(raw)
    print("|".join(n.get("name","?") + ":" + n.get("type","?") for n in nodes))
    print("continueOnFail", [n.get("name") for n in nodes if n.get("continueOnFail")])
except Exception as exc:
    print("PARSE", type(exc).__name__, "len", len(raw))
print("COUNTS", psql("SELECT name||'='||COUNT(*) FROM workflow_entity WHERE name ILIKE '%HOMESTEAD%' GROUP BY name;"))
