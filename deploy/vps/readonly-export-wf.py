#!/usr/bin/env python3
"""Read-only export of active Concierge n8n workflow, credentials scrubbed."""
import json
import re
import subprocess
import sys

WF_ID = "CAxj8CqpOL01WC9L"
SECRET_KEYS = re.compile(
    r"(password|token|secret|apikey|api_key|authorization|credential|cookie|bearer)",
    re.I,
)
SECRET_VAL = re.compile(
    r"(sk-[A-Za-z0-9_-]{10,}|Bearer\s+\S+|eyJ[A-Za-z0-9_-]{10,})",
    re.I,
)


def scrub(obj):
    if isinstance(obj, dict):
        out = {}
        for k, v in obj.items():
            if SECRET_KEYS.search(str(k)):
                out[k] = "[REDACTED]"
            else:
                out[k] = scrub(v)
        return out
    if isinstance(obj, list):
        return [scrub(x) for x in obj]
    if isinstance(obj, str):
        if SECRET_VAL.search(obj):
            return SECRET_VAL.sub("[REDACTED]", obj)
        if len(obj) > 80 and any(x in obj.lower() for x in ("secret", "token", "password")):
            return "[REDACTED_LONG]"
        return obj
    return obj


def psql(sql: str) -> str:
    r = subprocess.run(
        [
            "docker",
            "exec",
            "n8n_postgres",
            "psql",
            "-U",
            "n8nuser",
            "-d",
            "n8n",
            "-t",
            "-A",
            "-c",
            sql,
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    if r.returncode != 0:
        print(r.stderr, file=sys.stderr)
        sys.exit(r.returncode)
    return r.stdout.strip()


def main():
    meta = psql(
        f"SELECT id || chr(9) || name || chr(9) || active || chr(9) || \"updatedAt\" "
        f"FROM workflow_entity WHERE id='{WF_ID}';"
    )
    nodes = json.loads(psql(f"SELECT nodes::text FROM workflow_entity WHERE id='{WF_ID}';"))
    connections = json.loads(
        psql(f"SELECT connections::text FROM workflow_entity WHERE id='{WF_ID}';")
    )
    settings_raw = psql(f"SELECT settings::text FROM workflow_entity WHERE id='{WF_ID}';")
    settings = json.loads(settings_raw) if settings_raw else {}

    # Node summary for docs
    summary = []
    for n in nodes:
        summary.append(
            {
                "name": n.get("name"),
                "type": n.get("type"),
                "typeVersion": n.get("typeVersion"),
                "disabled": n.get("disabled", False),
                "position": n.get("position"),
            }
        )

    export = {
        "meta": {
            "id": WF_ID,
            "source": "VPS n8n_postgres workflow_entity read-only",
            "row": meta,
        },
        "name": "HOMESTEAD — Concierge Turn Coordinator (prod v2)",
        "active": True,
        "nodes": scrub(nodes),
        "connections": scrub(connections),
        "settings": scrub(settings),
        "nodeSummary": summary,
        "credentials": "STRIPPED",
        "pinData": None,
        "staticData": None,
    }
    out_path = "/tmp/concierge-wf-prod-sanitized.json"
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(export, f, ensure_ascii=False, indent=2)
    print(out_path)
    print("nodes=", len(nodes))
    for s in summary:
        print(f"NODE|{s['name']}|{s['type']}|disabled={s['disabled']}")


if __name__ == "__main__":
    main()
