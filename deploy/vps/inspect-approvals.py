#!/usr/bin/env python3
"""Read-only: approval status of recovered batch and related content. No secrets."""
import sqlite3

con = sqlite3.connect("file:/opt/apps/homestead/data/homestead.sqlite?mode=ro", uri=True)
print("=== recovered batch HB-2026-000001 ===")
try:
    row = con.execute(
        "SELECT public_id, status, substr(member_json,1,800), updated_at FROM content_photo_batches WHERE public_id='HB-2026-000001'"
    ).fetchone()
    print(row[0] if row else "missing", row[1] if row else "-", row[3] if row else "-")
    if row:
        print("members", row[2][:800])
except Exception as exc:
    print("batch", exc)

print("=== jobs 018 + 029-033 ===")
for row in con.execute(
    """
    SELECT public_id, status, approved_version, approved_at, recommended_publish_at, live_once, campaign_public_id
    FROM content_jobs
    WHERE public_id IN (
      'HC-2026-000018','HC-2026-000029','HC-2026-000030','HC-2026-000031',
      'HC-2026-000032','HC-2026-000033'
    )
    ORDER BY public_id
    """
):
    print(row)

print("=== latest versions ===")
for row in con.execute(
    """
    SELECT public_id, MAX(version), substr(copy,1,80)
    FROM content_versions
    WHERE public_id IN (
      'HC-2026-000018','HC-2026-000029','HC-2026-000030','HC-2026-000031',
      'HC-2026-000032','HC-2026-000033'
    )
    GROUP BY public_id
    ORDER BY public_id
    """
):
    print(row)

print("=== approval events ===")
for row in con.execute(
    """
    SELECT created_at, public_id, event, substr(detail,1,80)
    FROM content_events
    WHERE public_id IN (
      'HC-2026-000018','HC-2026-000029','HC-2026-000030','HC-2026-000031',
      'HC-2026-000032','HC-2026-000033'
    )
    AND event IN ('CONTENT_APPROVED','CONTENT_REJECTED','CONTENT_PUBLISHING','CONTENT_PUBLISHED')
    ORDER BY id
    """
):
    print(row)

print("=== publications of recovered ids ===")
for row in con.execute(
    """
    SELECT public_id, platform, status, dry_run, permalink, created_at
    FROM content_publications
    WHERE public_id IN (
      'HC-2026-000018','HC-2026-000029','HC-2026-000030','HC-2026-000031',
      'HC-2026-000032','HC-2026-000033'
    )
    ORDER BY id
    """
):
    print(row)

print("=== awaiting leftover studio ===")
for row in con.execute(
    """
    SELECT public_id, status, approved_version, recommended_publish_at, campaign_public_id
    FROM content_jobs
    WHERE status IN ('AWAITING_APPROVAL','APPROVED','RECEIVING','PROCESSING')
    ORDER BY public_id
    """
):
    print(row)
