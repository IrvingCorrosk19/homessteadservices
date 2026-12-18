#!/usr/bin/env python3
import json
import subprocess
import sys

subprocess.check_call(
    [
        "docker",
        "exec",
        "-u",
        "node",
        "n8n_n8n",
        "n8n",
        "export:workflow",
        "--id=m7JB7ZHZQrLlL3fF",
        "--output=/tmp/wf-live.json",
    ]
)
subprocess.check_call(["docker", "cp", "n8n_n8n:/tmp/wf-live.json", "/tmp/wf-live.json"])
wf = json.load(open("/tmp/wf-live.json", encoding="utf-8"))
w = wf[0] if isinstance(wf, list) else wf
sw = next(n for n in w["nodes"] if n.get("name") == "Switch nextAction")
print("numberOutputs", sw["parameters"].get("numberOutputs"))
print("output", sw["parameters"].get("output"))
conns = w.get("connections", {}).get("Switch nextAction", {}).get("main", [])
print("switch_outputs", len(conns))
for i, c in enumerate(conns):
    names = [x.get("node") for x in (c or [])]
    print(i, names)
print("greet_node", any(n.get("name") == "Reply greet" for n in w["nodes"]))

# Also check recent execution data for nextAction
import sqlite3

# n8n stores executions in postgres
out = subprocess.check_output(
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
        "SELECT id::text FROM execution_entity ORDER BY \"startedAt\" DESC LIMIT 3;",
    ],
    text=True,
)
print("recent_exec_ids", out.strip().splitlines())
