#!/usr/bin/env python3
import sqlite3

con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
print("=== HC-2026-000018 assets ===")
for row in con.execute(
    "SELECT version, asset_type, role, stored_filename, size FROM content_assets WHERE public_id='HC-2026-000018' ORDER BY id"
):
    print(row)
print("=== versions ===")
for row in con.execute(
    "SELECT version, kind, substr(copy,1,160) FROM content_versions WHERE public_id='HC-2026-000018'"
):
    print(row)
print("=== events ===")
for row in con.execute(
    "SELECT created_at, event, substr(detail,1,120) FROM content_events WHERE public_id='HC-2026-000018' ORDER BY id"
):
    print(row)
print("=== telegram updates last 12 ===")
for row in con.execute(
    "SELECT update_id, created_at FROM content_telegram_updates ORDER BY created_at DESC LIMIT 12"
):
    print(row)
