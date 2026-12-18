import sqlite3
c = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
print("messages", c.execute("SELECT channel, status, subject FROM service_request_messages WHERE public_id='HS-2026-000032'").fetchall())
print("cols", [r[1] for r in c.execute("PRAGMA table_info(service_request_messages)")])
