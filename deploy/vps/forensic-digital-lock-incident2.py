#!/usr/bin/env python3
import json
import sqlite3

DB = "/opt/apps/homestead/data/homestead.sqlite"
con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
con.row_factory = sqlite3.Row
cur = con.cursor()
print("TABLES", [r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()])

print("\n=== RECENT REQUESTS ===")
for r in cur.execute(
    "SELECT public_id, created_at, name, service, message, photos_json, facts_json FROM service_requests ORDER BY created_at DESC LIMIT 15"
):
    photos = json.loads(r["photos_json"] or "[]")
    print("---", r["public_id"], r["created_at"], r["service"], "n=", len(photos) if isinstance(photos, list) else "?")
    print("MSG:", (r["message"] or "")[:220].replace("\n", " | "))
    print("FACTS:", (r["facts_json"] or "")[:500])
    if isinstance(photos, list):
        for i, p in enumerate(photos[:6]):
            print(" PHOTO", i, p if isinstance(p, str) else json.dumps(p, ensure_ascii=False)[:220])

print("\n=== DIGITAL LOCK FACTS ===")
for r in cur.execute(
    "SELECT public_id, created_at, facts_json, photos_json FROM service_requests WHERE facts_json LIKE '%digitalLock%' OR message LIKE '%cerradura digital%' ORDER BY created_at DESC LIMIT 10"
):
    print(r["public_id"], r["created_at"])
    print((r["facts_json"] or "")[:800])

print("\n=== CONV SCHEMA ===")
print([x[1] for x in cur.execute("PRAGMA table_info(concierge_conversations)")])
print([x[1] for x in cur.execute("PRAGMA table_info(concierge_messages)")])
print([x[1] for x in cur.execute("PRAGMA table_info(concierge_photos)")])

print("\n=== RECENT CONVS WITH DIGITAL ===")
state_col = None
cols = [x[1] for x in cur.execute("PRAGMA table_info(concierge_conversations)")]
for c in ("state_json", "state", "facts_json"):
    if c in cols:
        state_col = c
        break
print("state_col", state_col)
if state_col:
    for r in cur.execute(
        f"SELECT id, updated_at, lead_public_id, {state_col} AS st FROM concierge_conversations ORDER BY updated_at DESC LIMIT 25"
    ):
        st = r["st"] or ""
        if "digitalLock" in st or "cerradura" in st.lower() or '"locksmith"' in st:
            print("CONV", r["id"], r["updated_at"], r["lead_public_id"])
            try:
                obj = json.loads(st)
                facts = obj.get("facts") or {}
                print(" photoCount", obj.get("photoCount"), "service", obj.get("primaryService") or obj.get("service"))
                print(" checklist", (facts.get("digitalLockChecklist") or "")[:600])
                print(" flow", facts.get("digitalLockFlow"))
            except Exception as e:
                print(" parse_err", e)

print("\n=== RECENT PHOTO MSGS ===")
for r in cur.execute(
    """
    SELECT conversation_id, role, substr(body,1,200) body, created_at
    FROM concierge_messages
    WHERE body LIKE '%Foto adjunta%' OR body LIKE '%frente%' OR body LIKE '%Gracias por las fotos%' OR body LIKE '%información visual%'
    ORDER BY created_at DESC LIMIT 50
    """
):
    print(dict(r))

print("\n=== CONCIERGE PHOTOS LAST 20 ===")
for r in cur.execute(
    "SELECT conversation_id, stored_as, mime, created_at FROM concierge_photos ORDER BY created_at DESC LIMIT 20"
):
    print(dict(r))
