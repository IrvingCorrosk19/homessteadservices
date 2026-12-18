#!/usr/bin/env python3
import sqlite3
import subprocess

def run(cmd):
    return subprocess.check_output(cmd, text=True, stderr=subprocess.STDOUT)

print("=== non-secret content flags ===")
for key in ["CONTENT_STUDIO_ENABLED", "CONTENT_MODE", "CONTENT_DRY_RUN", "CONTENT_TIMEZONE", "OPENAI_TEXT_MODEL", "OPENAI_IMAGE_MODEL", "MARKETING_INTELLIGENCE_SHADOW", "MARKETING_INTELLIGENCE_DRY_RUN"]:
    val = run(["docker", "exec", "homestead_web", "printenv", key]).strip()
    print(f"{key}={val}")

print("=== content studio executions ===")
print(run(["docker", "exec", "n8n_postgres", "psql", "-U", "n8nuser", "-d", "n8n", "-At", "-F", "|", "-c", 'SELECT w.name, e.status, e."startedAt" FROM execution_entity e JOIN workflow_entity w ON w.id=e."workflowId" WHERE w.name=\'HOMESTEAD — Content Studio\' ORDER BY e."startedAt" DESC LIMIT 8;']))

print("=== analytics/weekly last ===")
print(run(["docker", "exec", "n8n_postgres", "psql", "-U", "n8nuser", "-d", "n8n", "-At", "-F", "|", "-c", "SELECT w.name, e.status, e.\"startedAt\" FROM execution_entity e JOIN workflow_entity w ON w.id=e.\"workflowId\" WHERE w.name IN ('HOMESTEAD — Marketing Analytics Collector','HOMESTEAD — Weekly Marketing Report') ORDER BY e.\"startedAt\" DESC LIMIT 8;"]))

print("=== n8n variables names ===")
try:
    print(run(["docker", "exec", "n8n_postgres", "psql", "-U", "n8nuser", "-d", "n8n", "-At", "-c", "SELECT key FROM variables WHERE key IS NOT NULL LIMIT 50;"]))
except Exception as exc:
    print("vars_err", exc)

con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
print("=== job rows (ids/status only) ===")
print(con.execute("PRAGMA table_info(content_jobs)").fetchall())
for row in con.execute("SELECT public_id, status, source, created_at, updated_at FROM content_jobs"):
    print(row)
print("=== events table ===")
print(con.execute("SELECT name FROM sqlite_master WHERE name LIKE '%event%'").fetchall())
print("=== usage ===")
try:
    print(con.execute("SELECT kind, COUNT(*) FROM content_usage GROUP BY 1").fetchall())
except Exception as exc:
    print(exc)
print("=== assets ===")
try:
    print(con.execute("SELECT asset_type, COUNT(*) FROM content_assets GROUP BY 1").fetchall())
except Exception as exc:
    print(exc)
con.close()
print("DONE")
