#!/usr/bin/env python3
"""Read-only turn rows for conversation linked to HS-2026-000141."""
import json
import sqlite3
import re

DB = "/data/homestead.sqlite"
PHONE_RE = re.compile(r"\b(?:\+?\d{1,3}[\s-]?)?\d{3,4}[\s-]?\d{4}\b")


def scrub(s):
    if not isinstance(s, str):
        return s
    s = PHONE_RE.sub("[phone]", s)
    s = re.sub(r"(?i)\b[A-ZÁÉÍÓÚÑ][a-záéíóúñ]{2,}\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]{2,}\b", "[name]", s)
    return s


def main():
    con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    sr = con.execute(
        "SELECT conversation_id FROM service_requests WHERE public_id='HS-2026-000141'"
    ).fetchone()
    # Also find via messages / state
    conv_id = None
    if sr and sr["conversation_id"]:
        conv_id = sr["conversation_id"]
    if not conv_id:
        row = con.execute(
            """
            SELECT c.id FROM concierge_conversations c
            WHERE c.state_json LIKE '%HS-2026-000141%'
            ORDER BY c.updated_at DESC LIMIT 1
            """
        ).fetchone()
        conv_id = row["id"] if row else None
    print("conversation_id=", conv_id)
    if not conv_id:
        return
    # Try turn table names
    tables = [
        r[0]
        for r in con.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE '%turn%'"
        )
    ]
    print("turn_tables=", tables)
    for t in tables:
        cols = [r[1] for r in con.execute(f"PRAGMA table_info({t})")]
        print("cols", t, cols)
        q = f"SELECT * FROM {t} WHERE conversation_id=? ORDER BY rowid DESC LIMIT 20"
        try:
            rows = con.execute(q, (conv_id,)).fetchall()
        except Exception as e:
            print("query_fail", t, e)
            continue
        out = []
        for r in rows:
            d = {k: scrub(r[k]) if isinstance(r[k], str) else r[k] for k in r.keys()}
            # Truncate large JSON
            for k, v in list(d.items()):
                if isinstance(v, str) and len(v) > 800:
                    d[k] = v[:800] + "...[truncated]"
            out.append(d)
        print(json.dumps({"table": t, "rows": out}, ensure_ascii=False, indent=2)[:12000])


if __name__ == "__main__":
    main()
