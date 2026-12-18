#!/usr/bin/env python3
"""Read-only inspect. Prints no secret values."""
import sqlite3
import subprocess

def run(cmd):
    try:
        return subprocess.check_output(cmd, text=True, stderr=subprocess.STDOUT).strip()
    except subprocess.CalledProcessError as exc:
        return (exc.output or str(exc)).strip()

def env_flag(container, key):
    try:
        val = subprocess.check_output(
            ["docker", "exec", container, "printenv", key],
            text=True,
            stderr=subprocess.DEVNULL,
        ).strip()
        return "SET" if val else "EMPTY", val
    except subprocess.CalledProcessError:
        return "EMPTY", ""

print("=== homestead_web ===")
print(run(["docker", "ps", "--filter", "name=homestead_web", "--format", "{{.Names}} {{.Status}}"]))
print(run(["docker", "inspect", "homestead_web", "--format", "created={{.Created}} status={{.State.Status}}"]))

print("=== env SET/EMPTY ===")
for key in [
    "CONTENT_DRY_RUN",
    "CONTENT_MODE",
    "CONTENT_STUDIO_ENABLED",
    "CONTENT_PUBLISH_ENABLED",
    "FACEBOOK_PAGE_ID",
    "META_PAGE_ID",
    "INSTAGRAM_ACCOUNT_ID",
    "META_PAGE_ACCESS_TOKEN",
    "OPENAI_API_KEY",
    "CONTENT_MEDIA_SIGNING_SECRET",
    "N8N_HOMESTEAD_WEBHOOK_SECRET",
    "META_GRAPH_VERSION",
]:
    flag, raw = env_flag("homestead_web", key)
    if key in ("CONTENT_DRY_RUN", "CONTENT_MODE", "CONTENT_STUDIO_ENABLED", "CONTENT_PUBLISH_ENABLED", "META_GRAPH_VERSION"):
        print(f"{key}={raw or 'EMPTY'}")
    else:
        print(f"{key}={flag}")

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
            "SELECT id, name, active FROM workflow_entity WHERE name ILIKE '%HOMESTEAD%' ORDER BY name;",
        ]
    )
)

print("=== health ===")
print("loopback", run(["curl", "-sS", "-o", "/dev/null", "-w", "%{http_code}", "http://127.0.0.1:3091/api/health"]))
print("public", run(["curl", "-sS", "-o", "/dev/null", "-w", "%{http_code}", "https://homestead.lat/api/health"]))

con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
print("integrity", con.execute("PRAGMA integrity_check").fetchone()[0])
for table in [
    "service_requests",
    "revenue_appointments",
    "content_jobs",
    "content_publications",
    "telegram_operators",
    "content_assets",
]:
    try:
        print(table, con.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0])
    except sqlite3.Error:
        print(table, "MISSING")
try:
    print("content_job_statuses", con.execute("SELECT status, COUNT(*) FROM content_jobs GROUP BY status").fetchall())
except sqlite3.Error:
    pass
cols = [row[1] for row in con.execute("PRAGMA table_info(content_jobs)").fetchall()]
print("live_once_col", "live_once" in cols)
if "live_once" in cols:
    print("live_once_jobs", con.execute("SELECT COUNT(*) FROM content_jobs WHERE live_once != 0").fetchone()[0])
try:
    print("settings", con.execute("SELECT paused, mode FROM content_settings WHERE id=1").fetchone())
except sqlite3.Error as exc:
    print("settings", type(exc).__name__)
con.close()
print("INSPECT_OK")
