#!/usr/bin/env python3
import json
import os
import subprocess

BASE = "http://127.0.0.1:3091"
jar = "/tmp/hs-probe2.txt"
try:
    os.remove(jar)
except FileNotFoundError:
    pass


def say(msg: str) -> dict:
    body = json.dumps({"message": msg})
    out = subprocess.check_output(
        [
            "curl",
            "-sS",
            "-m",
            "60",
            "-c",
            jar,
            "-b",
            jar,
            "-H",
            "content-type: application/json",
            "-H",
            f"origin: {BASE}",
            "-X",
            "POST",
            f"{BASE}/api/concierge/chat",
            "--data-binary",
            body,
        ],
        text=True,
    )
    d = json.loads(out)
    print("U:", msg)
    print("A:", (d.get("reply") or "")[:200])
    print("turn", d.get("turnId"), "lead", d.get("leadId"))
    return d


def probe_route(turn_id: str) -> None:
    payload = json.dumps({"turnId": turn_id})
    script = f"""
SECRET=$(printenv CONCIERGE_INTERNAL_SECRET)
wget -qO- --timeout=20 \
  --header="content-type: application/json" \
  --header="x-homestead-internal-secret: $SECRET" \
  --post-data='{payload}' \
  http://127.0.0.1:3000/api/internal/concierge/route_decision
"""
    out = subprocess.check_output(["docker", "exec", "homestead_web", "sh", "-c", script], text=True)
    print("ROUTE:", out[:2500])
    try:
        data = json.loads(out)
        inner = data.get("data") or data
        print(
            "PARSED nextAction=",
            inner.get("nextAction"),
            "missing=",
            inner.get("missing"),
            "contact=",
            inner.get("contactStatus") or inner.get("phoneStatus"),
            "lead=",
            inner.get("activeLeadId"),
        )
    except Exception as exc:
        print("parse_err", exc)


say("Hola")
say("Necesito plomería: fuga debajo del lavamanos")
d = say("Soy Probe2, teléfono 65559902, estoy en Costa del Este")
probe_route(d["turnId"])
d2 = say("sí, créala")
probe_route(d2["turnId"])
