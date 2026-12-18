#!/bin/sh
set -e
python3 <<'PY'
import hashlib, os, shutil, sqlite3
db=sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
rows=db.execute(
    "SELECT id,asset_type,width,height,relative_path,stored_filename,sha256,size FROM content_assets WHERE public_id=?",
    ("HC-2026-000059",),
).fetchall()
job=db.execute(
    "SELECT public_id,status,approved_version,last_error FROM content_jobs WHERE public_id=?",
    ("HC-2026-000059",),
).fetchone()
pubs=db.execute(
    "SELECT platform,status,external_post_id FROM content_publications WHERE public_id=?",
    ("HC-2026-000059",),
).fetchall()
print("JOB", job)
print("PUBS", [(p[0], p[1], bool(p[2])) for p in pubs])
for r in rows:
    print("ASSET", r)
    p="/opt/apps/homestead/data/content/"+r[4]
    if os.path.isfile(p):
        b=open(p,"rb").read()
        h=hashlib.sha256(b).hexdigest()
        print(" FILE", len(b), h[:16], "match_db", h==r[6])
        if r[1]=="BRANDED":
            shutil.copy2(p, "/tmp/hc059-branded-final.jpg")
        if r[1]=="ORIGINAL":
            shutil.copy2(p, "/tmp/hc059-original.jpg")
print("DEPLOYED", open("/opt/apps/homestead/DEPLOYED_SHA").read().strip())
# dims via identify if available
os.system("python3 -c \"from PIL import Image; im=Image.open('/tmp/hc059-branded-final.jpg'); print('BRANDED_DIMS', im.size)\" 2>/dev/null || true")
PY
