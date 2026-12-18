#!/usr/bin/env python3
"""Controlled form canary for n8n master audit. Test phone 60001111. Does not change n8n."""
import json
import sqlite3
import time
import urllib.request
from pathlib import Path

DB = "/opt/apps/homestead/data/homestead.sqlite"
BASE = "http://127.0.0.1:3091"
MARKER = "N8N-MASTER-AUDIT-TEST"


def multipart(fields):
    boundary = "----HomesteadAuditBoundary"
    chunks = []
    for key, value in fields.items():
        chunks.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"{key}\"\r\n\r\n{value}\r\n")
    body = ("".join(chunks) + f"--{boundary}--\r\n").encode()
    return body, f"multipart/form-data; boundary={boundary}"


def main():
    before = sqlite3.connect(DB)
    req_before = before.execute("SELECT COUNT(*) FROM service_requests").fetchone()[0]
    tg_before = before.execute(
        "SELECT COUNT(*) FROM service_request_messages WHERE channel='TELEGRAM' AND status='SENT'"
    ).fetchone()[0]
    em_before = before.execute(
        "SELECT COUNT(*) FROM service_request_messages WHERE channel='EMAIL' AND status='SENT'"
    ).fetchone()[0]
    appt_before = before.execute("SELECT COUNT(*) FROM revenue_appointments").fetchone()[0]
    before.close()
    print("BEFORE", req_before, "tg", tg_before, "email", em_before, "appt", appt_before)

    body, ctype = multipart(
        {
            "name": "Auditoria n8n",
            "phone": "60001111",
            "email": "servicios@homestead.lat",
            "property": "apartment",
            "service": "ac",
            "message": f"{MARKER} Prueba controlada de solicitud. No es un cliente real.",
        }
    )
    t0 = time.time()
    req = urllib.request.Request(BASE + "/api/contact", data=body, method="POST")
    req.add_header("Content-Type", ctype)
    with urllib.request.urlopen(req, timeout=40) as res:
        payload = json.loads(res.read().decode())
        http = res.status
    elapsed = int((time.time() - t0) * 1000)
    print("HTTP", http, "BODY", payload, "CLIENT_MS", elapsed)
    request_id = payload.get("requestId")
    time.sleep(3)
    db = sqlite3.connect(DB)
    row = db.execute(
        "SELECT public_id, phone FROM service_requests WHERE public_id=?",
        (request_id,),
    ).fetchone()
    print("SQLITE_ROW", row)
    tg = db.execute(
        "SELECT status FROM service_request_messages WHERE public_id=? AND channel='TELEGRAM'",
        (request_id,),
    ).fetchall()
    em = db.execute(
        "SELECT status FROM service_request_messages WHERE public_id=? AND channel='EMAIL'",
        (request_id,),
    ).fetchall()
    print("TELEGRAM_MSG", tg, "EMAIL_MSG", em)
    appt_after = db.execute("SELECT COUNT(*) FROM revenue_appointments").fetchone()[0]
    print("APPOINTMENTS_UNCHANGED", appt_before == appt_after, appt_after)
    db.close()
    print("FORM_CANARY_OK", request_id)


if __name__ == "__main__":
    main()
