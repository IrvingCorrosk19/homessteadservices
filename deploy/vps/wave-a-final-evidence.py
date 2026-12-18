import sqlite3
from pathlib import Path

c = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
print("integrity", c.execute("PRAGMA integrity_check").fetchone()[0])
print("outbox", c.execute("SELECT status, COUNT(*) FROM automation_outbox GROUP BY status").fetchall())
print("idx", c.execute("SELECT name FROM sqlite_master WHERE name='idx_rev_appt_open_slot'").fetchone())
print("HS32", c.execute("SELECT public_id FROM service_requests WHERE public_id='HS-2026-000032'").fetchone())
print("HS32_outbox", c.execute("SELECT event_id, status, attempts FROM automation_outbox WHERE correlation_id='HS-2026-000032'").fetchall())
print("HS32_tg", c.execute("SELECT channel, status FROM service_request_messages WHERE public_id='HS-2026-000032'").fetchall())
print("HS33", c.execute("SELECT event_id, status, attempts, last_error FROM automation_outbox WHERE correlation_id='HS-2026-000033'").fetchall())
print("HS33_tg", c.execute("SELECT channel, status FROM service_request_messages WHERE public_id='HS-2026-000033'").fetchall())
print("HS34", c.execute("SELECT event_id, status FROM automation_outbox WHERE correlation_id='HS-2026-000034'").fetchall())
print("HS34_tg", c.execute("SELECT channel, status FROM service_request_messages WHERE public_id='HS-2026-000034'").fetchall())
print("HA", c.execute("SELECT appointment_id, lead_id, date, start_time, status FROM revenue_appointments ORDER BY created_at").fetchall())
print("notices", c.execute("SELECT notice_key, appointment_id, event_type FROM revenue_appointment_notices ORDER BY sent_at DESC LIMIT 8").fetchall())
print("tests", c.execute("SELECT lead_id, is_test FROM revenue_leads WHERE lead_id IN ('HS-2026-000032','HS-2026-000033','HS-2026-000034')").fetchall())
print("open_slots", c.execute("SELECT date, start_time, COUNT(*) FROM revenue_appointments WHERE status IN ('REQUESTED','PROPOSED','CONFIRMED','RESCHEDULED') GROUP BY date, start_time HAVING COUNT(*)>1").fetchall())
