#!/usr/bin/env python3
import sqlite3
c = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
print("TEST_APPT", c.execute("SELECT COUNT(*) FROM revenue_appointments WHERE appointment_id='HA-cafecafe'").fetchone()[0])
print("TEST_LEAD", c.execute("SELECT COUNT(*) FROM revenue_leads WHERE lead_id='HS-TEST-APPT01'").fetchone()[0])
print("REAL_024", c.execute("SELECT public_id FROM service_requests WHERE public_id='HS-2026-000024'").fetchone())
print("APPTS", c.execute("SELECT COUNT(*) FROM revenue_appointments").fetchone()[0])
