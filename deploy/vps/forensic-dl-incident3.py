#!/usr/bin/env python3
import hashlib
import json
import sqlite3
from pathlib import Path

cid = "1299a498-df78-4a1a-bd66-1bfd73f5684a"
con = sqlite3.connect("file:/opt/apps/homestead/data/homestead.sqlite?mode=ro", uri=True)
con.row_factory = sqlite3.Row
cur = con.cursor()

print("=== FULL MESSAGES ===")
for r in cur.execute(
    "SELECT role, body, created_at FROM concierge_messages WHERE conversation_id=? ORDER BY created_at",
    (cid,),
):
    print(r["created_at"], r["role"], "---")
    print(r["body"][:1200])
    print()

print("=== STATE ===")
st = cur.execute("SELECT state_json FROM concierge_conversations WHERE id=?", (cid,)).fetchone()["state_json"]
print(st)

print("=== PHOTO FILES ===")
base = Path(f"/opt/apps/homestead/data/concierge/{cid}")
for p in sorted(base.glob("photo-*")):
    data = p.read_bytes()
    print(p.name, "bytes", len(data), "sha", hashlib.sha256(data).hexdigest()[:16])

req = Path("/opt/apps/homestead/data/photos/HS-2026-000092")
if req.exists():
    for p in sorted(req.glob("*")):
        data = p.read_bytes()
        print("REQ", p.name, len(data), hashlib.sha256(data).hexdigest()[:16])

print("=== EVENTS ===")
try:
    for r in cur.execute(
        "SELECT * FROM concierge_events WHERE conversation_id=? ORDER BY created_at",
        (cid,),
    ):
        print(dict(r))
except Exception as e:
    print("events_err", e)
    print([x[1] for x in cur.execute("PRAGMA table_info(concierge_events)")])

print("=== USAGE ===")
for r in cur.execute("SELECT * FROM concierge_usage WHERE conversation_id=? ORDER BY created_at", (cid,)):
    print(dict(r))
