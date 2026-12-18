#!/usr/bin/env python3
"""Forensic dump for digital-lock photo incident on VPS."""
import json
import os
import sqlite3
import subprocess
from pathlib import Path

print("=== MOUNTS ===")
print(subprocess.check_output(
    ["docker", "inspect", "homestead_web", "--format", "{{range .Mounts}}{{.Source}} -> {{.Destination}}\n{{end}}"],
    text=True,
))

print("=== CONTAINER DATA ===")
print(subprocess.check_output(
    ["docker", "exec", "homestead_web", "sh", "-c", "ls -la /app/data; find /app/data -maxdepth 3 -type f 2>/dev/null | head -80"],
    text=True,
))

# Prefer host-mounted DB if present
host_candidates = []
for line in subprocess.check_output(
    ["docker", "inspect", "homestead_web", "--format", "{{range .Mounts}}{{.Source}}|{{.Destination}}\n{{end}}"],
    text=True,
).splitlines():
    if "|" in line:
        src, dst = line.split("|", 1)
        if "/app/data" in dst:
            host_candidates.append(src)

db = None
for base in host_candidates + ["/opt/apps/homestead/data", "/var/lib/docker/volumes"]:
    p = Path(base)
    if not p.exists():
        continue
    for f in p.rglob("*"):
        if f.is_file() and f.suffix in {".sqlite", ".db", ".sqlite3"} and "node_modules" not in str(f):
            print("FOUND_DB", f)
            db = str(f)

# fallback: copy from container
if not db:
    subprocess.check_call(["docker", "exec", "homestead_web", "sh", "-c", "ls /app/data"])
    os.makedirs("/tmp/hs-forensic", exist_ok=True)
    subprocess.check_call(["docker", "cp", "homestead_web:/app/data", "/tmp/hs-forensic/data"])
    for f in Path("/tmp/hs-forensic/data").rglob("*"):
        if f.is_file() and (f.suffix in {".sqlite", ".db", ".sqlite3"} or "sqlite" in f.name):
            print("COPIED_DB", f)
            db = str(f)

if not db:
    # list all files
    for f in Path("/tmp/hs-forensic/data").rglob("*"):
        if f.is_file():
            print("FILE", f, f.stat().st_size)
    raise SystemExit("NO_DB")

print("USING_DB", db)
con = sqlite3.connect(db)
con.row_factory = sqlite3.Row
cur = con.cursor()
print("TABLES", [r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()])

# recent service requests with locksmith / digital
rows = cur.execute(
    """
    SELECT public_id, created_at, name, service, message, photos_json, facts_json
    FROM service_requests
    ORDER BY created_at DESC
    LIMIT 15
    """
).fetchall()
for r in rows:
    msg = (r["message"] or "")[:120].replace("\n", " ")
    photos = []
    try:
        photos = json.loads(r["photos_json"] or "[]")
    except Exception:
        pass
    facts = (r["facts_json"] or "")[:300]
    print("---")
    print(r["public_id"], r["created_at"], r["service"], "photos=", len(photos) if isinstance(photos, list) else photos)
    print("MSG", msg)
    print("FACTS", facts)
    if isinstance(photos, list):
        for i, p in enumerate(photos[:6]):
            print(f"  PHOTO[{i}]", p if isinstance(p, str) else json.dumps(p)[:200])

# conversations mentioning digital / photos
try:
    convs = cur.execute(
        """
        SELECT id, updated_at, state_json, lead_public_id
        FROM concierge_conversations
        ORDER BY updated_at DESC
        LIMIT 20
        """
    ).fetchall()
except Exception as e:
    print("conv_err", e)
    # discover columns
    print(cur.execute("PRAGMA table_info(concierge_conversations)").fetchall())
    convs = []

for c in convs:
    state = c["state_json"] if "state_json" in c.keys() else None
    if not state:
        # try alternate
        keys = c.keys()
        print("CONV_KEYS", keys)
        break
    if "digital" in (state or "").lower() or "cerradura" in (state or "").lower() or "lock" in (state or "").lower():
        print("CONV", c["id"], c["updated_at"], "lead", c["lead_public_id"])
        try:
            st = json.loads(state)
            print("  photoCount", st.get("photoCount"), "service", st.get("service"), "facts_keys", list((st.get("facts") or {}).keys()))
            cl = (st.get("facts") or {}).get("digitalLockChecklist")
            print("  checklist", (cl or "")[:500])
        except Exception as e:
            print("  state_parse", e)

# recent photos table
try:
    photos = cur.execute(
        """
        SELECT conversation_id, stored_as, mime, created_at
        FROM concierge_photos
        ORDER BY created_at DESC
        LIMIT 30
        """
    ).fetchall()
    print("=== RECENT CONCIERGE PHOTOS ===")
    for p in photos:
        print(dict(p))
except Exception as e:
    print("photos_err", e)

# messages with Foto adjunta
try:
    msgs = cur.execute(
        """
        SELECT conversation_id, role, substr(body,1,180) as body, created_at
        FROM concierge_messages
        WHERE body LIKE '%Foto adjunta%' OR body LIKE '%frente%' OR body LIKE '%canto%' OR body LIKE '%Gracias por%'
        ORDER BY created_at DESC
        LIMIT 40
        """
    ).fetchall()
    print("=== RELEVANT MESSAGES ===")
    for m in msgs:
        print(dict(m))
except Exception as e:
    print("msg_err", e)
