#!/usr/bin/env python3
"""Verify live posts via Graph + public HTTP. Never prints tokens."""
import json
import re
import sqlite3
import subprocess
import urllib.error
import urllib.parse
import urllib.request

GRAPH = "https://graph.facebook.com/v22.0"
JOB = "HC-2026-000024"


def env(key):
    return subprocess.check_output(
        ["docker", "exec", "homestead_web", "printenv", key],
        text=True,
        stderr=subprocess.DEVNULL,
    ).strip()


def redact(msg):
    text = str(msg or "")
    text = re.sub(r"access_token=[^&\s]+", "access_token=[REDACTED]", text, flags=re.I)
    text = re.sub(r"\bEAA[A-Za-z0-9]+", "[REDACTED_TOKEN]", text)
    return text[:180]


def graph_get(path, token, params=None):
    query = dict(params or {})
    query["access_token"] = token
    url = f"{GRAPH}/{path.lstrip('/')}?{urllib.parse.urlencode(query)}"
    req = urllib.request.Request(url, method="GET", headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            return resp.status, json.loads(resp.read().decode() or "{}")
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode() if exc.fp else ""
        try:
            parsed = json.loads(raw) if raw else {}
        except json.JSONDecodeError:
            parsed = {"error": {"message": "http_error"}}
        err = parsed.get("error") or {}
        return exc.code, {"error": {"message": redact(err.get("message") or "http_error")}}


def http_status(url):
    req = urllib.request.Request(url, method="GET", headers={"User-Agent": "Mozilla/5.0 HomesteadVerify"})
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            return resp.status, (resp.geturl() or url)[:120]
    except urllib.error.HTTPError as exc:
        return exc.code, url[:120]


token = env("META_PAGE_ACCESS_TOKEN")
print("CONTENT_DRY_RUN", env("CONTENT_DRY_RUN"))
print("CONTENT_MODE", env("CONTENT_MODE"))
con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
con.row_factory = sqlite3.Row
print("job", dict(con.execute("SELECT public_id, status, live_once FROM content_jobs WHERE public_id=?", (JOB,)).fetchone()))
rows = list(con.execute(
    "SELECT platform, dry_run, status, external_post_id, permalink FROM content_publications WHERE public_id=? AND dry_run=0",
    (JOB,),
))
for row in rows:
    print("row", dict(row))
    pid = row["external_post_id"]
    if row["platform"] == "instagram":
        st, body = graph_get(pid, token, {"fields": "id,permalink,shortcode,timestamp,media_type"})
        print("ig_graph", st, {k: body.get(k) for k in ("id", "permalink", "shortcode", "timestamp", "media_type", "error") if k in body or body.get("error")})
    else:
        st, body = graph_get(pid, token, {"fields": "id,permalink_url,created_time"})
        print("fb_graph", st, {k: body.get(k) for k in ("id", "permalink_url", "created_time", "error") if k in body or body.get("error")})
    if row["permalink"]:
        hs, final = http_status(row["permalink"])
        print("permalink_http", row["platform"], hs, final)
con.close()
print("VERIFY_POSTS_DONE")
