#!/usr/bin/env python3
"""Form regression + short booking confirmation after hotfix."""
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
        with urllib.request.urlopen(req, timeout=60) as res:
            set_cookie = res.headers.get("Set-Cookie", "")
            if "hs_cid=" in set_cookie:
                self.cookie = set_cookie.split(";")[0]
            return json.loads(res.read().decode())

    def say(self, message):
        data = self.call({"message": message})
        print("USER:", message)
        print("BOT:", data.get("reply"))
        print("LEAD:", data.get("leadId"), "APPT:", data.get("appointmentId"))
        print("---")
        time.sleep(0.2)
        return data


def form_regression():
    boundary = "----HSForm"
    fields = [
        ("name", "V2 Form Regression"),
        ("phone", "60001111"),
        ("email", "v2form@homestead.lat"),
        ("property", "apartment"),
        ("service", "ac"),
        ("message", "V2-TEST-FORM-REGRESSION. No publicar. Aire de prueba."),
    ]
    parts = []
    for name, value in fields:
        parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n")
    parts.append(f"--{boundary}--\r\n")
    body = "".join(parts).encode()
    req = urllib.request.Request(BASE + "/api/contact", data=body, method="POST")
    req.add_header("Content-Type", f"multipart/form-data; boundary={boundary}")
    with urllib.request.urlopen(req, timeout=40) as res:
        data = json.loads(res.read().decode())
    print("FORM", res.status if False else "OK", data)
    return data


def main():
    form = form_regression()
    chat = Chat()
    chat.call({"event": "CHAT_STARTED"})
    chat.say("necesito areglar una fuga del fregador")
    chat.say("Cuánto me cobran?")
    last = chat.say("Soy Ana en El Cangrejo 60001111. V2-TEST-CONFIRM. Mañana a las 10. Sí, confirma esa hora.")
    if not last.get("appointmentId"):
        last = chat.say("Confirmo mañana a las 10:00.")
    conn = sqlite3.connect(DB)
    n = conn.execute("SELECT COUNT(*) FROM revenue_appointments").fetchone()[0]
    print("DB_APPOINTMENTS_TOTAL", n)
    print("FORM_ID", form.get("requestId"))
    print("CONFIRM_REPLY_HAS_AGEND", "agend" in str(last.get("reply") or "").lower())
    conn.close()


if __name__ == "__main__":
    main()
