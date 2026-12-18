#!/usr/bin/env python3
import json
import sqlite3

c = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
print(
    "hs",
    c.execute(
        """SELECT public_id,status,phone,service,substr(message,1,60)
           FROM service_requests
           WHERE phone LIKE '%655577%'
           ORDER BY rowid DESC LIMIT 10"""
    ).fetchall(),
)
rows = c.execute(
    "SELECT id FROM concierge_conversations ORDER BY rowid DESC LIMIT 8"
).fetchall()
for (cid,) in rows:
    st = json.loads(
        c.execute(
            "SELECT state_json FROM concierge_conversations WHERE id=?", (cid,)
        ).fetchone()[0]
    )
    print(
        cid[:8],
        "svc=",
        st.get("primaryService") or st.get("service"),
        "prob=",
        (st.get("problem") or "")[:40],
        "phone=",
        st.get("phone"),
        "contact=",
        st.get("contactStatus"),
        "facts_reset=",
        (st.get("facts") or {}).get("resetAt"),
        "gen=",
        (st.get("facts") or {}).get("conversationGeneration"),
    )
c.close()
