#!/usr/bin/env python3
import json
import re
import subprocess
import sys

exec_id = sys.argv[1] if len(sys.argv) > 1 else "9817"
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
        f'SELECT data FROM execution_data WHERE "executionId"={exec_id};',
    ],
    text=True,
)
print("EXEC", exec_id, "len", len(raw))
for token in [
    "UPSERT_AND_CONTINUE",
    "ASK_MISSING",
    "switchIndex",
    "GREET",
    "compose_ask",
    "upsert_request",
    "Plan nextAction",
    "Tool upsert_request",
    "Tool compose_ask missing",
]:
    print(token, raw.find(token))

print("nextActions", re.findall(r'"nextAction":"([^"]+)"', raw)[:30])
print("switchIndexes", re.findall(r'"switchIndex":(\d+)', raw)[:30])
print("lastNode", re.findall(r'"lastNodeExecuted":"([^"]+)"', raw)[:5])
keys = re.findall(r'"(Tool [^"\\]+|Plan nextAction|Switch nextAction|Reply greet)"', raw)
print("keys", list(dict.fromkeys(keys))[:50])

idx = raw.find("switchIndex")
if idx >= 0:
    print("CTX", raw[max(0, idx - 100) : idx + 180])

# Try unflatten n8n v1 format
try:
    doc = json.loads(raw)

    def unflatten(data):
        if not (isinstance(data, list) and data and isinstance(data[0], dict) and "version" in data[0]):
            return data
        root = data[0]

        def resolve(v):
            if isinstance(v, str) and v.isdigit():
                return resolve(data[int(v)])
            if isinstance(v, list):
                return [resolve(x) for x in v]
            if isinstance(v, dict):
                return {k: resolve(val) for k, val in v.items()}
            return v

        return resolve(root)

    flat = unflatten(doc)
    run = (((flat.get("resultData") or {}).get("runData")) or {})
    for name in [
        "Tool route_decision",
        "Plan nextAction",
        "Switch nextAction",
        "Tool upsert_request",
        "Tool compose_ask missing",
    ]:
        entries = run.get(name)
        print("NODE", name, "PRESENT" if entries else "ABSENT")
        if not entries:
            continue
        main = entries[0].get("data", {}).get("main", [])
        for oi, out in enumerate(main):
            if not out:
                continue
            j = out[0].get("json", {})
            keep = {}
            for k in ("nextAction", "switchIndex", "missing", "ok", "tool", "kind", "reply"):
                if k in j:
                    keep[k] = j[k]
            if "data" in j and isinstance(j["data"], dict):
                keep["data.nextAction"] = j["data"].get("nextAction")
                keep["data.missing"] = j["data"].get("missing")
            print(" ", oi, json.dumps(keep, ensure_ascii=False)[:400])
except Exception as e:
    print("unflatten_err", type(e), e)
