#!/usr/bin/env python3
import sqlite3
from datetime import datetime, timezone

con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
print("ERRORS")
for row in con.execute(
    "SELECT event_type, attempts, substr(last_error,1,120), substr(idempotency_key,1,50) FROM automation_outbox WHERE attempts>0 AND status!='DELIVERED' LIMIT 10"
):
    print(row)
print("NEW_CREATED")
for row in con.execute("SELECT public_id, created_at, status FROM service_requests WHERE status='NEW' ORDER BY created_at DESC LIMIT 8"):
    print(row)
print("NEW_OLDEST")
for row in con.execute("SELECT public_id, created_at FROM service_requests WHERE status='NEW' ORDER BY created_at ASC LIMIT 5"):
    print(row)

now = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
canary = (
    "idempotency_key LIKE '%HS-B-%' OR idempotency_key LIKE '%HS-2026-000036%' OR idempotency_key LIKE '%HS-2026-006470%' OR event_type='daily.brief.ready'"
)
cur = con.execute(
    f"""UPDATE automation_outbox
        SET status='SKIPPED', last_error='wave_b_historic_backlog_suppressed', updated_at=?
        WHERE status IN ('PENDING','PROCESSING')
          AND event_type IN ('lead.rescue_eligible','sla.first_response','sla.escalation')
          AND NOT ({canary})""",
    (now,),
)
con.commit()
print("SKIPPED", cur.rowcount)
print("REMAINING", con.execute("SELECT event_type, status, COUNT(*) FROM automation_outbox GROUP BY 1,2").fetchall())
con.close()
