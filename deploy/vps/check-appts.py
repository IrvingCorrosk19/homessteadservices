#!/usr/bin/env python3
import json, sqlite3, urllib.request
from pathlib import Path
ENV = "/opt/apps/homestead/deploy/vps/.env"
DB = "/opt/apps/homestead/data/homestead.sqlite"
BASE = "http://127.0.0.1:3091"
values = {}
for line in Path(ENV).read_text(encoding="utf-8").splitlines():
    if "=" in line and not line.startswith("#"):
        k,v = line.split("=",1)
        values[k.strip()] = v.strip().strip('"')
body = json.dumps({"password": values.get("ADMIN_PASSWORD",""), "returnUrl":"/admin/citas"}).encode()
req = urllib.request.Request(BASE+"/api/admin/login", data=body, method="POST")
req.add_header("Content-Type","application/json")
with urllib.request.urlopen(req, timeout=20) as res:
    token = (res.headers.get("Set-Cookie") or "").split(";")[0]
req2 = urllib.request.Request(BASE+"/api/admin/appointments")
req2.add_header("Cookie", token)
with urllib.request.urlopen(req2, timeout=20) as res:
    appts = json.loads(res.read().decode()).get("appointments") or []
conn = sqlite3.connect(DB)
dbn = conn.execute("SELECT COUNT(*) FROM revenue_appointments").fetchone()[0]
print("DB", dbn, "API", len(appts))
print("API_ROWS", [{"id":a.get("appointmentId"),"lead":a.get("leadId"),"date":a.get("date"),"time":a.get("startTime"),"origin":a.get("originLabel")} for a in appts])
conn.close()
