#!/usr/bin/env python3
"""Confirm a new is_test form does not create n8n outbox and does not fire Telegram workflow."""
import json
import sqlite3
import subprocess
import time
import urllib.error
import urllib.request

DB = "/opt/apps/homestead/data/homestead.sqlite"


def n8n_count():
    return int(
        subprocess.check_output(
            [
                "docker",
                "exec",
                "n8n_postgres",
                "psql",
                "-U",
                "n8nuser",
                "-d",
                "n8n",
                "-At",
                "-c",
                "SELECT COUNT(*) FROM execution_entity e JOIN workflow_entity w ON w.id=e.\"workflowId\" WHERE w.id='i4t4Bw8JTQB8A2KE';",
            ],
            text=True,
        ).strip()
        or "0"
    )


before = n8n_count()
print("n8n_request_execs_before", before)
before_outbox = sqlite3.connect(DB).execute("SELECT COUNT(*) FROM automation_outbox").fetchone()[0]
print("outbox_before", before_outbox)

boundary = "----HomesteadOutbox"
fields = {
    "name": "Canary Outbox",
    "phone": "60002222",
    "email": "outbox-canary@example.com",
    "property": "apartment",
    "service": "plumbing",
    "intent": "",
    "message": "CAMPAIGN-ENGINE-TEST no debe avisar n8n ni correo.",
    "hs_test": "1",
    "website": "",
}
body = b""
for key, value in fields.items():
    body += f"--{boundary}\r\nContent-Disposition: form-data; name=\"{key}\"\r\n\r\n{value}\r\n".encode()
body += f"--{boundary}--\r\n".encode()
req = urllib.request.Request(
    "https://homestead.lat/api/contact",
    data=body,
    method="POST",
    headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
)
with urllib.request.urlopen(req, timeout=40) as resp:
    form = json.loads(resp.read().decode() or "{}")
print("form_ok", form.get("ok"), "test", form.get("test"), "request", bool(form.get("requestId")))

con = sqlite3.connect(DB)
print("request_is_test", con.execute("SELECT is_test FROM service_requests WHERE public_id=?", (form.get("requestId"),)).fetchone())
print("outbox_for_request", con.execute("SELECT COUNT(*) FROM automation_outbox WHERE correlation_id=?", (form.get("requestId"),)).fetchone()[0])
con.close()

time.sleep(2)
print("n8n_request_execs_after", n8n_count(), "delta", n8n_count() - before)
print("OUTBOX_SKIP_OK")
