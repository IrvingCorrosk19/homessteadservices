#!/usr/bin/env python3
import sqlite3
import json

db = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
active = db.execute(
    "SELECT COUNT(*) FROM telegram_operators WHERE is_active=1 AND role!='PENDING'"
).fetchone()[0]
pending = db.execute("SELECT COUNT(*) FROM telegram_operators WHERE role='PENDING'").fetchone()[0]
inactive = db.execute(
    "SELECT COUNT(*) FROM telegram_operators WHERE is_active=0 AND role!='PENDING'"
).fetchone()[0]
owners = db.execute(
    "SELECT COUNT(*) FROM telegram_operators WHERE role='OWNER' AND is_active=1"
).fetchone()[0]
rows = db.execute(
    """SELECT role, display_name, is_active,
              CASE WHEN last_seen_at IS NOT NULL AND last_seen_at != '' THEN 1 ELSE 0 END
       FROM telegram_operators ORDER BY id"""
).fetchall()
print("ACTIVE_OPERATORS=" + str(active))
print("PENDING=" + str(pending))
print("INACTIVE=" + str(inactive))
print("OWNERS_ACTIVE=" + str(owners))
print("ROWS=" + json.dumps([{"role": r[0], "name": r[1], "active": r[2], "seen": r[3]} for r in rows]))
