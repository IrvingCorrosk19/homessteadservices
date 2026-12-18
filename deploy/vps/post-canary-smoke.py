#!/usr/bin/env python3
import json, sqlite3, subprocess, time, urllib.error, urllib.request

def env(key):
    try:
        return subprocess.check_output(["docker", "exec", "homestead_web", "printenv", key], text=True, stderr=subprocess.DEVNULL).strip()
    except subprocess.CalledProcessError:
        return ""

def homestead_post(path, payload, secret, timeout=60):
    ts = str(int(time.time()))
    body = json.dumps(payload).encode()
    req = urllib.request.Request(
        f"http://127.0.0.1:3091{path}",
        data=body,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "X-Homestead-Webhook-Secret": secret,
            "X-Homestead-Timestamp": ts,
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, json.loads(resp.read().decode() or "{}")
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode() if exc.fp else ""
        try:
            parsed = json.loads(raw) if raw else {}
        except json.JSONDecodeError:
            parsed = {"raw": raw[:180]}
        return exc.code, parsed

secret = env("N8N_HOMESTEAD_WEBHOOK_SECRET")
st, tick = homestead_post("/api/internal/content/scheduler-tick", {"event": "content.scheduler.tick"}, secret, timeout=90)
print("scheduler_http", st, "ok", tick.get("ok"), "published_n", len(tick.get("published") or []), "skipped", tick.get("skipped"))

req = urllib.request.Request("https://homestead.lat/api/concierge/chat", data=b"{}", method="POST", headers={"Content-Type": "application/json"})
try:
    with urllib.request.urlopen(req, timeout=20) as resp:
        print("concierge_http", resp.status)
except urllib.error.HTTPError as exc:
    print("concierge_http", exc.code)

con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
print("integrity", con.execute("PRAGMA integrity_check").fetchone()[0])
print("requests", con.execute("SELECT COUNT(*) FROM service_requests").fetchone()[0])
print("appointments", con.execute("SELECT COUNT(*) FROM revenue_appointments").fetchone()[0])
print("campaigns", con.execute("SELECT public_id, status, is_test FROM campaigns ORDER BY public_id").fetchall())
print("review_pieces", con.execute("SELECT public_id, status, version FROM campaign_pieces WHERE campaign_id='CM-2026-000002' ORDER BY public_id").fetchall())
print("live_once", con.execute("SELECT COUNT(*) FROM content_jobs WHERE live_once=1").fetchone()[0])
con.close()

logs = subprocess.check_output(["docker", "logs", "--since", "20m", "homestead_web"], text=True, stderr=subprocess.STDOUT)
print("telegram_api_failed", logs.count("TelegramApiFailed"))
print("content_simulated", logs.count("CONTENT_SIMULATED") + logs.count("stage=dry-run") + logs.count('"stage":"dry-run"'))
print("graph_calls", "graph.facebook.com" in logs.lower())

execs = subprocess.check_output(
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
        'SELECT w.name, e.status, e."startedAt" FROM execution_entity e JOIN workflow_entity w ON w.id=e."workflowId" WHERE w.id IN (\'nGiCm9Yt3PzPzDP9\',\'ZiQfUIPtEq3RsqVW\',\'aSGBqm6D5SjSsYGL\',\'x9PZMUr4NNvvlv8i\',\'i4t4Bw8JTQB8A2KE\') ORDER BY e."startedAt" DESC LIMIT 12;',
    ],
    text=True,
)
print("N8N_RECENT")
print(execs.strip())
print("POST_CANARY_OK")
