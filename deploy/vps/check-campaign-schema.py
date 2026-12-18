import sqlite3

c = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
print("INTEGRITY", c.execute("PRAGMA integrity_check").fetchone()[0])
print("REQUESTS", c.execute("SELECT COUNT(*) FROM service_requests").fetchone()[0])
print("APPOINTMENTS", c.execute("SELECT COUNT(*) FROM revenue_appointments").fetchone()[0])
jobs = [r[1] for r in c.execute("PRAGMA table_info(content_jobs)")]
reqs = [r[1] for r in c.execute("PRAGMA table_info(service_requests)")]
names = [r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table'")]
print("CAMPAIGN_JOB_COL", "campaign_public_id" in jobs)
print("REQ_CAMPAIGN_COL", "campaign_public_id" in reqs)
print("CAMPAIGNS_TABLE", "campaigns" in names)
print("PIECES_TABLE", "campaign_pieces" in names)
c.close()
