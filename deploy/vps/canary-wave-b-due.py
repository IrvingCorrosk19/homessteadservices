#!/usr/bin/env python3
import sqlite3
import time

pid = open("/tmp/wave-b-n8n-pid").read().strip()
now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
con.execute("UPDATE automation_outbox SET next_attempt_at=? WHERE idempotency_key=?", (now, f"sla.first:{pid}"))
con.commit()
print("DUE_NOW", pid)
con.close()
