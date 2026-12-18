#!/usr/bin/env python3
import subprocess

def psql(sql: str) -> str:
    return subprocess.check_output(
        ["docker", "exec", "n8n_postgres", "psql", "-U", "n8nuser", "-d", "n8n", "-At", "-F", "|", "-c", sql],
        text=True,
    ).strip()

print("SCHEDULER_ROW")
print(psql('SELECT id, "versionId", "activeVersionId", "versionCounter", "triggerCount", active FROM workflow_entity WHERE id=\'nGiCm9Yt3PzPzDP9\';'))
print("HISTORY_COLS")
print(psql("SELECT column_name||'|'||data_type FROM information_schema.columns WHERE table_name='workflow_history' ORDER BY ordinal_position;"))
print("HISTORY_ROWS")
print(psql("SELECT \"versionId\", \"updatedAt\" FROM workflow_history WHERE \"workflowId\"='nGiCm9Yt3PzPzDP9' ORDER BY \"updatedAt\" DESC LIMIT 5;"))
print("PUBLISH_COLS")
print(psql("SELECT column_name||'|'||data_type FROM information_schema.columns WHERE table_name='workflow_publish_history' ORDER BY ordinal_position;"))
