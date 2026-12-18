#!/usr/bin/env python3
"""Read-only Homestead content/n8n audit. Prints no secrets."""
import json
import sqlite3
import subprocess
import urllib.request

KEYS = [
    "CONTENT_STUDIO_ENABLED",
    "CONTENT_MODE",
    "CONTENT_DRY_RUN",
    "CONTENT_TIMEZONE",
    "META_PAGE_ACCESS_TOKEN",
    "META_PAGE_ID",
    "FACEBOOK_PAGE_ID",
    "INSTAGRAM_ACCOUNT_ID",
    "OPENAI_API_KEY",
    "OPENAI_TEXT_MODEL",
    "OPENAI_IMAGE_MODEL",
    "TELEGRAM_BOT_TOKEN",
    "TELEGRAM_WEBHOOK_SECRET",
    "HOMESTEAD_TELEGRAM_CHAT_ID",
    "MARKETING_INTELLIGENCE_SHADOW",
    "MARKETING_INTELLIGENCE_DRY_RUN",
]


def run(cmd):
    return subprocess.check_output(cmd, text=True, stderr=subprocess.STDOUT)


print("=== homestead env keys SET/EMPTY ===")
for key in KEYS:
    try:
        val = run(["docker", "exec", "homestead_web", "printenv", key]).strip()
        print(f"{key}=SET" if val else f"{key}=EMPTY")
    except subprocess.CalledProcessError:
        print(f"{key}=EMPTY")

print("=== n8n homestead workflows ===")
print(
    run(
        [
            "docker",
            "exec",
            "n8n_postgres",
            "psql",
            "-U",
            "n8nuser",
            "-d",
            "n8n",
            "-At",
            "-F",
            "|",
            "-c",
            'SELECT id, name, active, "updatedAt" FROM workflow_entity WHERE name ILIKE \'%HOMESTEAD%\' OR name ILIKE \'%Content%\' ORDER BY name;',
        ]
    )
)

print("=== n8n recent homestead executions ===")
print(
    run(
        [
            "docker",
            "exec",
            "n8n_postgres",
            "psql",
            "-U",
            "n8nuser",
            "-d",
            "n8n",
            "-At",
            "-F",
            "|",
            "-c",
            'SELECT w.name, e.status, e."startedAt", COALESCE(e."stoppedAt"::text,\'\'), COALESCE(e.mode,\'\') FROM execution_entity e JOIN workflow_entity w ON w.id=e."workflowId" WHERE w.name ILIKE \'%HOMESTEAD%\' ORDER BY e."startedAt" DESC LIMIT 40;',
        ]
    )
)

print("=== n8n execution counts 14d ===")
print(
    run(
        [
            "docker",
            "exec",
            "n8n_postgres",
            "psql",
            "-U",
            "n8nuser",
            "-d",
            "n8n",
            "-At",
            "-F",
            "|",
            "-c",
            "SELECT w.name, e.status, COUNT(*) FROM execution_entity e JOIN workflow_entity w ON w.id=e.\"workflowId\" WHERE w.name ILIKE '%HOMESTEAD%' AND e.\"startedAt\" > NOW() - INTERVAL '14 days' GROUP BY 1,2 ORDER BY 1,2;",
        ]
    )
)

print("=== n8n error executions homestead ===")
print(
    run(
        [
            "docker",
            "exec",
            "n8n_postgres",
            "psql",
            "-U",
            "n8nuser",
            "-d",
            "n8n",
            "-At",
            "-F",
            "|",
            "-c",
            'SELECT w.name, e.status, e."startedAt" FROM execution_entity e JOIN workflow_entity w ON w.id=e."workflowId" WHERE w.name ILIKE \'%HOMESTEAD%\' AND e.status IN (\'error\',\'crashed\',\'failed\') ORDER BY e."startedAt" DESC LIMIT 20;',
        ]
    )
)

print("=== sqlite content ===")
con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
print(
    "tables",
    [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'content%'").fetchall()],
)
print("jobs", con.execute("SELECT COUNT(*) FROM content_jobs").fetchone()[0])
print("jobs_by_status")
for row in con.execute("SELECT status, COUNT(*) FROM content_jobs GROUP BY 1"):
    print(row[0], row[1])
try:
    print("publications", con.execute("SELECT COUNT(*) FROM content_publications").fetchone()[0])
    print("pub_by")
    for row in con.execute("SELECT platform, status, dry_run, COUNT(*) FROM content_publications GROUP BY 1,2,3"):
        print(row)
except Exception as exc:
    print("publications_err", type(exc).__name__)
print("settings")
cols = [x[1] for x in con.execute("PRAGMA table_info(content_settings)").fetchall()]
print("cols", cols)
row = con.execute("SELECT * FROM content_settings LIMIT 1").fetchone()
if row:
    for name, value in zip(cols, row):
        lowered = name.lower()
        if any(part in lowered for part in ("token", "secret", "pass", "key")):
            print(name, "REDACTED")
        else:
            print(name, value)
print("events_last")
try:
    for row in con.execute(
        "SELECT created_at, event_type, public_id, detail FROM content_events ORDER BY id DESC LIMIT 12"
    ):
        print(row[0], row[1], row[2], (row[3] or "")[:80])
except Exception as exc:
    print("events_err", type(exc).__name__)
con.close()

print("=== telegram webhook url only ===")
try:
    token = run(["docker", "exec", "homestead_web", "printenv", "TELEGRAM_BOT_TOKEN"]).strip()
except subprocess.CalledProcessError:
    token = ""
if not token:
    print("WEBHOOK=NO_TOKEN")
else:
    with urllib.request.urlopen(f"https://api.telegram.org/bot{token}/getWebhookInfo", timeout=20) as resp:
        data = json.load(resp)
    result = data.get("result") or {}
    print("ok", data.get("ok"))
    print("url", result.get("url", ""))
    print("pending", result.get("pending_update_count"))
    print("last_error", (result.get("last_error_message") or "")[:160])

print("READ_ONLY_DONE")
