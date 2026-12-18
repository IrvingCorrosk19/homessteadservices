#!/usr/bin/env python3
import json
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
doc = json.loads(raw)
print("top_len", len(doc) if isinstance(doc, list) else type(doc))

# Print interesting indices around plan output
for i in [152, 153, 154, 159, 160, 161, 162, 163, 164, 165, 166, 167, 168, 169, 170]:
    if isinstance(doc, list) and i < len(doc):
        v = doc[i]
        s = json.dumps(v, ensure_ascii=False)
        print(f"[{i}]", s[:300])

# Find string values that look like actions
if isinstance(doc, list):
    for i, v in enumerate(doc):
        if isinstance(v, str) and v in (
            "UPSERT_AND_CONTINUE",
            "ASK_MISSING",
            "GREET",
            "route_decision",
            "compose_ask",
            "upsert_request",
        ):
            print(f"STR[{i}]={v}")
        if isinstance(v, dict) and ("nextAction" in v or "switchIndex" in v or "ok" in v and "tool" in v):
            print(f"DICT[{i}]", json.dumps(v, ensure_ascii=False)[:250])

# Manual resolve of Plan item using pointers in the CTX we saw
# {"turnId":"152","conversationId":"153","executionId":"154","nextAction":"160","switchIndex":13,...}
print("--- resolved plan ---")
if isinstance(doc, list):
    plan = {
        "turnId": doc[152] if len(doc) > 152 else None,
        "conversationId": doc[153] if len(doc) > 153 else None,
        "executionId": doc[154] if len(doc) > 154 else None,
        "nextAction": doc[160] if len(doc) > 160 else None,
        "switchIndex": 13,
        "missing": doc[161] if len(doc) > 161 else None,
        "routeOk": False,
    }
    print(plan)
    # route tool response dict at  ? find ok:true tool
    for i, v in enumerate(doc):
        if isinstance(v, dict) and v.get("ok") is True and "tool" in v:
            tool = doc[int(v["tool"])] if isinstance(v.get("tool"), str) and str(v["tool"]).isdigit() else v.get("tool")
            data_ref = v.get("data")
            data = doc[int(data_ref)] if isinstance(data_ref, str) and str(data_ref).isdigit() else data_ref
            print(f"OK_TOOL[{i}] tool={tool} data_keys={list(data)[:12] if isinstance(data, dict) else type(data)}")
            if isinstance(data, dict):
                na = data.get("nextAction")
                if isinstance(na, str) and na.isdigit():
                    na = doc[int(na)]
                print("  nextAction=", na, "missing=", data.get("missing"))
        if isinstance(v, dict) and v.get("ok") is False:
            print(f"OK_FALSE[{i}]", json.dumps(v, ensure_ascii=False)[:300])
