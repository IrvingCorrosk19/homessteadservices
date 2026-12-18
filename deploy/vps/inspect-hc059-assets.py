#!/usr/bin/env python3
import json
import sqlite3

con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
con.row_factory = sqlite3.Row
print("COLS", [r[1] for r in con.execute("PRAGMA table_info(content_assets)").fetchall()])
rows = con.execute(
    "SELECT * FROM content_assets WHERE public_id='HC-2026-000059' ORDER BY id"
).fetchall()
out = []
for r in rows:
    d = {k: r[k] for k in r.keys() if k not in ("bytes",)}
    w, h = d.get("width") or 0, d.get("height") or 0
    d["ratio"] = (w / h) if w and h else None
    if "sha256" in d and d["sha256"]:
        d["sha256"] = str(d["sha256"])[:16]
    out.append(d)
print(json.dumps(out, indent=2, default=str))
con.close()
