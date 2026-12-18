#!/usr/bin/env python3
import json
import os
import pathlib
import sqlite3

con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
con.row_factory = sqlite3.Row

jobs = con.execute(
    """
    SELECT public_id, status, last_error, approved_version, format, updated_at, created_at
    FROM content_jobs
    ORDER BY updated_at DESC
    LIMIT 15
    """
).fetchall()
print("JOBS", json.dumps([dict(r) for r in jobs], indent=2))

pubs = con.execute(
    """
    SELECT public_id, platform, status, substr(COALESCE(error,''),1,200) AS error, updated_at
    FROM content_publications
    ORDER BY updated_at DESC
    LIMIT 25
    """
).fetchall()
print("PUBS", json.dumps([dict(r) for r in pubs], indent=2))

ids = [r["public_id"] for r in jobs[:6]]
if ids:
    qmarks = ",".join("?" for _ in ids)
    assets = con.execute(
        f"""
        SELECT public_id, asset_type, role, width, height, size_bytes,
               substr(sha256,1,12) AS sha, stored_filename
        FROM content_assets
        WHERE public_id IN ({qmarks})
        ORDER BY public_id, id
        """,
        ids,
    ).fetchall()
    print("ASSETS", json.dumps([dict(r) for r in assets], indent=2))

p = pathlib.Path("/opt/apps/homestead/src/lib/control-intake.ts")
print("INTAKE_EXISTS", p.exists())
if p.exists():
    t = p.read_text(encoding="utf-8", errors="ignore")
    print("HAS_brandedSocialSet", "brandedSocialSet" in t)
    print("HAS_enhanceDeterministic", "enhanceDeterministic" in t)
    print("USES_FEED_CROP", "1080" in t and "1350" in t and ("cover" in t or "FEED" in t or "brandedSocialSet" in t))

jobs_dir = "/opt/apps/homestead/src/app/api/admin/content/jobs"
print("JOBS_API", os.listdir(jobs_dir) if os.path.isdir(jobs_dir) else None)
print("MEDIA_ROUTE", os.path.isdir(os.path.join(jobs_dir, "[publicId]", "media")))

for marker in ("/opt/apps/homestead/DEPLOYED_SHA", "/opt/apps/homestead/.deploy-sha"):
    if os.path.isfile(marker):
        print("MARKER", marker, open(marker, encoding="utf-8", errors="ignore").read().strip())

con.close()
