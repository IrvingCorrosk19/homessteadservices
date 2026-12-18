#!/usr/bin/env python3
import sqlite3
con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
print("BY_STATUS", con.execute("SELECT status, COUNT(*) FROM automation_outbox GROUP BY status").fetchall())
print("BY_TYPE_STATUS", con.execute("SELECT event_type, status, COUNT(*) FROM automation_outbox GROUP BY 1,2 ORDER BY 3 DESC").fetchall())
print("OLDEST_PENDING")
for row in con.execute("SELECT created_at, event_type, substr(idempotency_key,1,60), attempts FROM automation_outbox WHERE status='PENDING' ORDER BY created_at ASC LIMIT 12"):
    print(row)
print("NEWEST_PENDING")
for row in con.execute("SELECT created_at, event_type, substr(idempotency_key,1,60), attempts FROM automation_outbox WHERE status='PENDING' ORDER BY created_at DESC LIMIT 8"):
    print(row)
con.close()
