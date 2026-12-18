#!/usr/bin/env python3
import json
import re
import sqlite3

DB = "/opt/apps/homestead/data/homestead.sqlite"
PHONE = re.compile(r"\b(?:\+?\d{1,3}[\s-]?)?\d{3,4}[\s-]?\d{4}\b")


def scrub(s):
    if not isinstance(s, str):
        return s
    return PHONE.sub("[phone]", s)[:800]


def main():
    con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    tables = [
        r[0]
        for r in con.execute(
            "SELECT name FROM sqlite_master WHERE type='table' "
            "AND (name LIKE '%turn%' OR name LIKE 'concierge%') ORDER BY name"
        )
    ]
    print("tables", tables)
    row = con.execute(
        "SELECT id FROM concierge_conversations "
        "WHERE state_json LIKE '%HS-2026-000141%' ORDER BY updated_at DESC LIMIT 1"
    ).fetchone()
    cid = row["id"] if row else None
    print("cid", cid)
    if not cid:
        return
    for t in tables:
        if "turn" not in t.lower():
            continue
        cols = [r[1] for r in con.execute(f"PRAGMA table_info({t})")]
        print("cols", t, cols)
        if "conversation_id" not in cols:
            continue
        rows = con.execute(
            f"SELECT * FROM {t} WHERE conversation_id=? ORDER BY rowid DESC LIMIT 12",
            (cid,),
        ).fetchall()
        out = []
        for r in rows:
            d = {k: scrub(r[k]) if isinstance(r[k], str) else r[k] for k in r.keys()}
            out.append(d)
        print(json.dumps({"table": t, "n": len(out), "rows": out}, ensure_ascii=False)[:16000])


if __name__ == "__main__":
    main()
