import sqlite3
c=sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
print(c.execute("select public_id,status,mix_type,content_type,created_at,updated_at from content_jobs").fetchall())
print("events_cols", [x[1] for x in c.execute("PRAGMA table_info(content_events)").fetchall()])
print("events_n", c.execute("select COUNT(*) from content_events").fetchone())
print("usage", c.execute("select COUNT(*) from content_usage").fetchone())
print("assets", c.execute("select COUNT(*) from content_assets").fetchone())
print("versions", c.execute("select COUNT(*) from content_versions").fetchone())
c.close()
