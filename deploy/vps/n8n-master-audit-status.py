#!/usr/bin/env python3
import sqlite3, subprocess
print("N8N_EXEC")
print(subprocess.check_output(["docker","exec","n8n_postgres","psql","-U","n8nuser","-d","n8n","-t","-A","-F","|","-c",
"SELECT w.name, COUNT(*) FROM execution_entity e JOIN workflow_entity w ON w.id=e.\"workflowId\" GROUP BY 1 ORDER BY 2 DESC;"], text=True))
d=sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
print("JOBS", d.execute("select public_id,status from content_jobs").fetchall())
print("APPT", d.execute("select appointment_id,date,start_time,status,source from revenue_appointments").fetchall())
print("REQ31", d.execute("select public_id,service from service_requests where public_id='HS-2026-000031'").fetchone())
