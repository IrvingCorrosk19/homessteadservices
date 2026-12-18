#!/usr/bin/env python3
import json, sqlite3, subprocess, time, urllib.error, urllib.request

def env(key):
    try:
        return subprocess.check_output(["docker", "exec", "homestead_web", "printenv", key], text=True, stderr=subprocess.DEVNULL).strip()
    except subprocess.CalledProcessError:
        return ""

secret = env("N8N_HOMESTEAD_WEBHOOK_SECRET")
ts = str(int(time.time()))
body = json.dumps({"action": "guard"}).encode()
req = urllib.request.Request(
    "http://127.0.0.1:3091/api/internal/content/campaign-ops",
    data=body,
    method="POST",
    headers={
        "Content-Type": "application/json",
        "X-Homestead-Webhook-Secret": secret,
        "X-Homestead-Timestamp": ts,
    },
)
try:
    with urllib.request.urlopen(req, timeout=30) as resp:
        print("HTTP", resp.status)
        print(resp.read().decode()[:800])
except urllib.error.HTTPError as exc:
    raw = exc.read().decode() if exc.fp else ""
    print("HTTP", exc.code)
    print(raw[:800])

con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
cols = [r[1] for r in con.execute("PRAGMA table_info(content_jobs)")]
print("live_once_col", "live_once" in cols)
print("campaigns", con.execute("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'campaign%'").fetchall())
print("integrity", con.execute("PRAGMA integrity_check").fetchone()[0])
con.close()
print("logs")
print(subprocess.check_output(["docker", "logs", "--tail", "40", "homestead_web"], text=True, stderr=subprocess.STDOUT)[-2500:])
