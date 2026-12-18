#!/usr/bin/env python3
"""Canary B: chat booking to a free slot. Test phone 60001111."""
import json
import sqlite3
import time
import urllib.request
from pathlib import Path

DB = "/opt/apps/homestead/data/homestead.sqlite"
ENV = "/opt/apps/homestead/deploy/vps/.env"
BASE = "http://127.0.0.1:3091"


def env_map():
    values = {}
    for line in Path(ENV).read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        values[key.strip()] = val.strip().strip('"')
    return values


class Chat:
    def __init__(self):
        self.cookie = ""

    def call(self, payload, method="POST"):
        body = json.dumps(payload).encode() if method == "POST" else None
        req = urllib.request.Request(BASE + "/api/concierge/chat", data=body, method=method)
        if method == "POST":
            req.add_header("Content-Type", "application/json")
        if self.cookie:
            req.add_header("Cookie", self.cookie)
        with urllib.request.urlopen(req, timeout=90) as res:
            set_cookie = res.headers.get("Set-Cookie", "")
            if "hs_cid=" in set_cookie:
                self.cookie = set_cookie.split(";")[0]
            return res.status, json.loads(res.read().decode())

    def say(self, message):
        status, data = self.call({"message": message})
        print("USER:", message)
        print("BOT:", (data.get("reply") or "")[:240])
        print("LEAD:", data.get("leadId"), "APPT:", data.get("appointmentId"))
        print("---")
        return data


def admin_appts(password):
    body = json.dumps({"password": password, "returnUrl": "/admin/citas"}).encode()
    req = urllib.request.Request(BASE + "/api/admin/login", data=body, method="POST")
    req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, timeout=20) as res:
        cookie = res.headers.get("Set-Cookie", "")
        token = cookie.split(";")[0] if "hs_admin=" in cookie else ""
    req2 = urllib.request.Request(BASE + "/api/admin/appointments")
    if token:
        req2.add_header("Cookie", token)
    with urllib.request.urlopen(req2, timeout=20) as res:
        data = json.loads(res.read().decode())
    return data.get("appointments") or []


def main():
    values = env_map()
    chat = Chat()
    chat.call({"event": "CHAT_STARTED"})
    chat.say("hola")
    chat.say("mi aire no enfria y esta botando agua")
    chat.say("Soy Elena, estoy en San Francisco, mi numero es 60001111. WAVE-A-TEST")
    chat.say("Quiero visita el lunes 24 de agosto a las 4 de la tarde")
    last = chat.say("Si, confirmo esa visita del 24 de agosto a las 4:00 p. m.")
    if not last.get("appointmentId"):
        last = chat.say("Confirmo la cita, por favor agendala.")
    appt = last.get("appointmentId") or ""
    lead = last.get("leadId") or ""
    con = sqlite3.connect(DB)
    row = con.execute(
        "SELECT appointment_id, date, start_time, status FROM revenue_appointments WHERE appointment_id=?",
        (appt,),
    ).fetchone() if appt else None
    hs = con.execute("SELECT public_id FROM service_requests WHERE public_id=?", (lead,)).fetchone() if lead else None
    con.close()
    listed = [item.get("appointmentId") or item.get("id") for item in admin_appts(values.get("ADMIN_PASSWORD") or "")]
    in_admin = appt in listed
    print("SQLITE_APPT", row)
    print("HS", hs)
    print("IN_ADMIN", in_admin)
    print("CANARY_B", "PASS" if appt.startswith("HA-") and row and hs else "FAIL", appt, lead)


if __name__ == "__main__":
    main()
