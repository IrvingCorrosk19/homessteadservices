#!/usr/bin/env python3
import json
import subprocess

exec_id = subprocess.check_output(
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
        'SELECT id::text FROM execution_entity ORDER BY "startedAt" DESC LIMIT 1;',
    ],
    text=True,
).strip()
print("EXEC", exec_id)

# Try to get execution data via n8n API or DB
raw = subprocess.check_output(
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
        f"SELECT left(COALESCE(data,''), 20) FROM execution_data WHERE \"executionId\"={exec_id};",
    ],
    text=True,
).strip()
print("data_prefix", raw[:80] if raw else "EMPTY")

# Alternative: workflow history from recent chat — call tools simulating n8n path
import urllib.request

secret = subprocess.check_output(
    ["docker", "exec", "homestead_web", "printenv", "CONCIERGE_INTERNAL_SECRET"],
    text=True,
).strip()


def post(path, body):
    req = urllib.request.Request(
        f"http://127.0.0.1:3091/api/internal/concierge/{path}",
        data=json.dumps(body).encode(),
        headers={
            "content-type": "application/json",
            "x-homestead-internal-secret": secret,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as res:
        return json.loads(res.read().decode())


# Fresh conversation via chat cookie simulation: use start + tools
# Use public chat to create conversation
import http.cookiejar
import urllib.request as ur

jar = http.cookiejar.CookieJar()
opener = ur.build_opener(ur.HTTPCookieProcessor(jar))


def chat(msg):
    req = ur.Request(
        "http://127.0.0.1:3091/api/concierge/chat",
        data=json.dumps({"message": msg}).encode(),
        headers={"content-type": "application/json", "origin": "http://127.0.0.1:3091"},
        method="POST",
    )
    with opener.open(req, timeout=60) as res:
        return json.loads(res.read().decode())


r1 = chat("Hola")
print("CHAT1", r1.get("status"), (r1.get("reply") or "")[:120], "n8n", r1.get("n8nExecutionId"))
cid = None
for c in jar:
    if c.name == "hs_cid":
        cid = c.value
print("CID", cid)

# What did route say for that turn?
route = post(
    "route_decision",
    {"conversationId": cid, "turnId": r1.get("turnId"), "text": "Hola"},
)
print("ROUTE_AFTER", route.get("data", {}).get("nextAction"))

# Full create path
r2 = chat("fuga de plomeria debajo del lavamanos")
r3 = chat("Soy Luz Probe tel 65557703 estoy en Paitilla")
r4 = chat("registra la solicitud")
print("R3", (r3.get("reply") or "")[:160], "lead", r3.get("leadId"))
print("R4", (r4.get("reply") or "")[:160], "lead", r4.get("leadId"))

import sqlite3

db = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
st = json.loads(
    db.execute("SELECT state_json FROM concierge_conversations WHERE id=?", (cid,)).fetchone()[0]
)
print(
    "STATE",
    st.get("contactStatus"),
    st.get("phone"),
    st.get("location"),
    st.get("activeLeadId"),
    (st.get("problem") or "")[:40],
)
hs = db.execute(
    "SELECT public_id, status, phone, service FROM service_requests WHERE phone LIKE '%65557703%' ORDER BY rowid DESC LIMIT 3"
).fetchall()
print("HS_ROWS", hs)
db.close()
