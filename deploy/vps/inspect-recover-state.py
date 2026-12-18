#!/usr/bin/env python3
import os
import sqlite3

con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
print("content_jobs", con.execute("SELECT COUNT(*) FROM content_jobs").fetchone()[0])
print("=== newest jobs ===")
for row in con.execute(
    "SELECT public_id, status, photo_batch_id, substr(last_error,1,80), created_at FROM content_jobs ORDER BY id DESC LIMIT 12"
):
    print(row)
print("=== originals newest ===")
for row in con.execute(
    """
    SELECT public_id, COUNT(*) FROM content_assets
    WHERE asset_type='ORIGINAL' AND public_id IN (
      SELECT public_id FROM content_jobs ORDER BY id DESC LIMIT 12
    )
    GROUP BY public_id
    """
):
    print(row)
print("=== 018 still published ===")
print(con.execute("SELECT public_id, status FROM content_jobs WHERE public_id='HC-2026-000018'").fetchone())
print("=== tables ===")
print("intake", con.execute("SELECT name FROM sqlite_master WHERE name='content_photo_intake'").fetchone())
print("batches", con.execute("SELECT name FROM sqlite_master WHERE name='content_photo_batches'").fetchone())
try:
    print("batches rows", con.execute("SELECT public_id, status, member_json FROM content_photo_batches").fetchall())
except Exception as exc:
    print("batches err", exc)
