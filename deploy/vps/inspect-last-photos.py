#!/usr/bin/env python3
"""Read-only: last Telegram/content photos. No secrets. No writes."""
import os
import sqlite3

db = os.environ.get("HOMESTEAD_SQLITE", "/opt/apps/homestead/data/homestead.sqlite")
con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
con.row_factory = sqlite3.Row
cols = {row[1] for row in con.execute("PRAGMA table_info(content_jobs)")}

select_cols = ["public_id", "status", "created_at", "updated_at"]
for name in ("format", "media_group_id", "campaign_public_id", "recommended_publish_at"):
    if name in cols:
        select_cols.append(name)

print("=== recent content_jobs ===")
jobs = con.execute(
    f"SELECT {', '.join(select_cols)} FROM content_jobs ORDER BY datetime(created_at) DESC, id DESC LIMIT 25"
).fetchall()
for row in jobs:
    bits = [row["public_id"], f"status={row['status']}"]
    if "format" in cols:
        bits.append(f"fmt={row['format']}")
    if "media_group_id" in cols:
        bits.append(f"group={row['media_group_id'] or '-'}")
    if "campaign_public_id" in cols:
        bits.append(f"camp={row['campaign_public_id'] or '-'}")
    if "recommended_publish_at" in cols:
        bits.append(f"at={row['recommended_publish_at'] or '-'}")
    bits.append(f"created={row['created_at']}")
    print(" ".join(bits))

print("=== originals per job (recent) ===")
for row in jobs:
    assets = con.execute(
        """
        SELECT stored_filename, size, sha256, telegram_file_id, relative_path
        FROM content_assets
        WHERE public_id = ? AND asset_type = 'ORIGINAL'
        ORDER BY id
        """,
        (row["public_id"],),
    ).fetchall()
    if not assets:
        continue
    print(f"{row['public_id']} originals={len(assets)} status={row['status']}")
    for asset in assets:
        print(
            f"  {asset['stored_filename']} bytes={asset['size']} "
            f"file={'set' if asset['telegram_file_id'] else 'none'} "
            f"path={asset['relative_path']}"
        )

print("=== publications ===")
try:
    for row in con.execute(
        """
        SELECT public_id, platform, status, dry_run, permalink, created_at
        FROM content_publications
        ORDER BY id DESC LIMIT 20
        """
    ):
        print(
            f"{row['public_id']} {row['platform']} {row['status']} dry={row['dry_run']} "
            f"{row['permalink'] or ''} {row['created_at']}"
        )
except sqlite3.OperationalError as exc:
    print("publications", exc)

print("=== disk originals exist? ===")
root = "/opt/apps/homestead/data/content"
for row in jobs:
    assets = con.execute(
        "SELECT relative_path FROM content_assets WHERE public_id = ? AND asset_type = 'ORIGINAL' ORDER BY id",
        (row["public_id"],),
    ).fetchall()
    for asset in assets:
        path = os.path.join(root, asset["relative_path"].replace("/", os.sep))
        print(f"{row['public_id']} {asset['relative_path']} exists={os.path.isfile(path)}")

print("=== events recent ===")
try:
    for row in con.execute(
        """
        SELECT public_id, event, substr(detail,1,80) as detail, created_at
        FROM content_events
        WHERE event IN ('CONTENT_RECEIVED','CONTENT_APPROVED','CONTENT_PUBLISHING','CONTENT_PROCESSED')
        ORDER BY id DESC LIMIT 30
        """
    ):
        print(f"{row['created_at']} {row['public_id']} {row['event']} {row['detail']}")
except sqlite3.OperationalError as exc:
    print("events", exc)
