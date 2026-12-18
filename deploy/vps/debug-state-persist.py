#!/usr/bin/env python3
import http.cookiejar
import json
import sqlite3
import urllib.request as ur

jar = http.cookiejar.CookieJar()
opener = ur.build_opener(ur.HTTPCookieProcessor(jar))


def chat(msg):
    req = ur.Request(
        "http://127.0.0.1:3091/api/concierge/chat",
        data=json.dumps({"message": msg}).encode(),
        headers={"content-type": "application/json", "origin": "http://127.0.0.1:3091"},
        method="POST",
    )
    with opener.open(req, timeout=60) as res:
        return json.loads(res.read().decode())


def cid():
    for c in jar:
        if c.name == "hs_cid":
            return c.value
    return ""


for msg in [
    "Hola",
    "fuga de plomeria debajo del lavamanos",
    "Soy Luz Probe telefono 65557703 estoy en Paitilla",
]:
    r = chat(msg)
    print("MSG", msg)
    print("  reply", (r.get("reply") or "")[:140])
    print("  turn", r.get("turnId"), "n8n", r.get("n8nExecutionId"), "lead", r.get("leadId"))
    conv = cid()
    db = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
    row = db.execute(
        "SELECT state_json FROM concierge_conversations WHERE id=?", (conv,)
    ).fetchone()
    st = json.loads(row[0]) if row else {}
    print(
        "  state",
        "contact=",
        st.get("contactStatus"),
        "phone=",
        st.get("phone"),
        "loc=",
        st.get("location"),
        "name=",
        st.get("name"),
        "svc=",
        st.get("primaryService") or st.get("service"),
        "prob=",
        (st.get("problem") or "")[:50],
    )
    turns = db.execute(
        "SELECT turn_id, status, substr(user_text,1,40), substr(reply_json,1,80) FROM concierge_turns WHERE conversation_id=? ORDER BY rowid DESC LIMIT 2",
        (conv,),
    ).fetchall()
    print("  turns", turns)
    db.close()
    print("---")
