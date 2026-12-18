#!/usr/bin/env python3
"""Canary B2: accept a slot the model already offered."""
import json
import sqlite3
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
            return json.loads(res.read().decode())

    def say(self, message):
        data = self.call({"message": message})
        print("USER:", message)
        print("BOT:", (data.get("reply") or "")[:300])
        print("LEAD:", data.get("leadId"), "APPT:", data.get("appointmentId"))
        print("---")
        return data


def admin_has(password, appt):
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
    ids = [item.get("appointmentId") for item in (data.get("appointments") or [])]
    return appt in ids, len(ids)


def main():
    values = env_map()
    chat = Chat()
    chat.call({"event": "CHAT_STARTED"})
    chat.say("hola")
    chat.say("El aire no enfria y bota agua")
    chat.say("Elena, San Francisco, 60001111. WAVE-A-TEST")
    offered = chat.say("El domingo a las 4 de la tarde")
    last = chat.say("Si, confirmo la visita del domingo 23 de agosto a las 4:00 p. m.")
    if not last.get("appointmentId"):
        last = chat.say("Confirmo, agendala por favor a las 4:00 p. m. del domingo.")
    appt = last.get("appointmentId") or offered.get("appointmentId") or ""
    lead = last.get("leadId") or offered.get("leadId") or ""
    con = sqlite3.connect(DB)
    row = con.execute(
        "SELECT appointment_id, lead_id, date, start_time, status FROM revenue_appointments WHERE appointment_id=?",
        (appt,),
    ).fetchone() if appt else None
    hs = con.execute("SELECT public_id FROM service_requests WHERE public_id=?", (lead,)).fetchone() if lead else None
    tg_count = con.execute(
        "SELECT COUNT(*) FROM service_request_messages WHERE public_id=? AND channel='TELEGRAM' AND status='SENT'",
        (lead,),
    ).fetchone()[0] if lead else 0
    con.close()
    in_admin, admin_n = admin_has(values.get("ADMIN_PASSWORD") or "", appt)
    print("SQLITE_APPT", row)
    print("HS", hs, "SOLICITUD_TG", tg_count)
    print("IN_ADMIN", in_admin, "ADMIN_COUNT", admin_n)
    print("CANARY_B", "PASS" if appt.startswith("HA-") and row and hs else "FAIL", appt, lead)


if __name__ == "__main__":
    main()
