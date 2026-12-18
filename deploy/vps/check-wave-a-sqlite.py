import sqlite3
c = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
print("integrity", c.execute("PRAGMA integrity_check").fetchone()[0])
names = [r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table'")]
print("outbox_table", "automation_outbox" in names)
print("requests", c.execute("SELECT COUNT(*) FROM service_requests").fetchone()[0])
print("appts", c.execute("SELECT COUNT(*) FROM revenue_appointments").fetchone()[0])
if "automation_outbox" in names:
    print("outbox_rows", c.execute("SELECT COUNT(*) FROM automation_outbox").fetchone()[0])
    print("outbox_by_status", c.execute("SELECT status, COUNT(*) FROM automation_outbox GROUP BY status").fetchall())
