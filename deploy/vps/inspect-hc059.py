#!/usr/bin/env python3
import json
import sqlite3

con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
con.row_factory = sqlite3.Row
pid = "HC-2026-000059"
print("JOB", dict(con.execute("SELECT * FROM content_jobs WHERE public_id=?", (pid,)).fetchone() or {}))
cols = [r[1] for r in con.execute("PRAGMA table_info(content_publications)").fetchall()]
print("PUB_COLS", cols)
order = "created_at" if "created_at" in cols else "id"
pubs = con.execute(
    f"SELECT * FROM content_publications WHERE public_id=? ORDER BY {order} DESC",
    (pid,),
).fetchall()
print("PUBS", json.dumps([{k: r[k] for k in r.keys() if k != "caption"} for r in pubs], indent=2, default=str))
assets = con.execute(
    """
    SELECT id, asset_type, role, width, height, size_bytes, substr(sha256,1,16) sha, stored_filename, version
    FROM content_assets WHERE public_id=? ORDER BY id
    """,
    (pid,),
).fetchall()
print("ASSETS", json.dumps([dict(r) for r in assets], indent=2))
# ratios
for a in assets:
    w, h = a["width"] or 0, a["height"] or 0
    ratio = (w / h) if w and h else None
    print(f"RATIO id={a['id']} type={a['asset_type']} {w}x{h} ratio={ratio}")
con.close()
