#!/usr/bin/env python3
import json
import subprocess
import sys

exec_id = sys.argv[1] if len(sys.argv) > 1 else ""
if not exec_id:
    # latest for concierge wf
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
            "SELECT id FROM execution_entity WHERE \"workflowId\"='uLbtunHQvB5TCnjH' ORDER BY \"startedAt\" DESC LIMIT 1;",
        ],
        text=True,
    ).strip()
print("EXEC", exec_id)

# Prefer n8n CLI / API via docker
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
        f"SELECT length(data::text), substring(data::text,1,200) FROM execution_data WHERE \"executionId\"={exec_id};",
    ],
    text=True,
)
print("META", raw[:300])

# Export via n8n if possible
try:
    subprocess.check_call(
        [
            "docker",
            "exec",
            "-u",
            "node",
            "n8n_n8n",
            "n8n",
            "export:execution",
            f"--id={exec_id}",
            f"--output=/tmp/exec-{exec_id}.json",
        ]
    )
    subprocess.check_call(["docker", "cp", f"n8n_n8n:/tmp/exec-{exec_id}.json", f"/tmp/exec-{exec_id}.json"])
    path = f"/tmp/exec-{exec_id}.json"
except Exception as e:
    print("export_fail", e)
    # fallback: read compressed data
    path = None

if path:
    doc = json.loads(open(path, encoding="utf-8").read())
    # structure varies
    runs = doc if isinstance(doc, list) else [doc]
    for item in runs[:1]:
        data = item.get("data") or item
        result = data.get("resultData") or data.get("data", {}).get("resultData") or {}
        run_data = result.get("runData") or {}
        for node_name in [
            "Tool route_decision",
            "Plan nextAction",
            "Switch nextAction",
            "Tool upsert_request",
            "Tool compose_ask missing",
            "Reply greet",
        ]:
            entries = run_data.get(node_name)
            if not entries:
                print(f"NODE {node_name}: ABSENT")
                continue
            print(f"NODE {node_name}: runs={len(entries)}")
            try:
                main = entries[0].get("data", {}).get("main", [])
                # for switch, multiple outputs
                for oi, out in enumerate(main):
                    if not out:
                        continue
                    j = out[0].get("json", {})
                    slim = {
                        k: j.get(k)
                        for k in (
                            "nextAction",
                            "switchIndex",
                            "missing",
                            "ok",
                            "tool",
                            "data",
                            "kind",
                            "reply",
                            "statusCode",
                            "body",
                        )
                        if k in j or k in ("nextAction", "switchIndex", "missing", "ok", "tool")
                    }
                    # truncate data
                    if isinstance(slim.get("data"), dict):
                        slim["data"] = {
                            k: slim["data"].get(k)
                            for k in ("nextAction", "missing", "activeLeadId", "ok")
                            if k in slim["data"]
                        }
                    if isinstance(slim.get("body"), (dict, str)):
                        b = slim["body"]
                        if isinstance(b, str):
                            slim["body"] = b[:200]
                        else:
                            slim["body"] = {k: b.get(k) for k in list(b)[:8]}
                    print(f"  out[{oi}]:", json.dumps(slim, ensure_ascii=False)[:500])
            except Exception as ex:
                print("  err", ex)
