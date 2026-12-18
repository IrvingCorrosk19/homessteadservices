#!/usr/bin/env python3
"""n8n 2.3 workflow inventory. Read-only. No secret values."""
import json
import re
import subprocess
from collections import defaultdict

SECRET_RE = re.compile(r"(sk-[A-Za-z0-9]{10,}|[0-9]{8,10}:[A-Za-z0-9_-]{30,})")


def psql(sql, timeout=90):
    try:
        return subprocess.check_output(
            ["docker", "exec", "n8n_postgres", "psql", "-U", "n8nuser", "-d", "n8n", "-t", "-A", "-c", sql],
            text=True,
            stderr=subprocess.STDOUT,
            timeout=timeout,
        ).strip()
    except subprocess.CalledProcessError as exc:
        return f"ERR:{exc.output[-800:]}"


raw = psql(
    """SELECT json_agg(json_build_object(
        'id', id,
        'name', name,
        'active', active,
        'archived', "isArchived",
        'triggerCount', "triggerCount",
        'updatedAt', "updatedAt",
        'createdAt', "createdAt",
        'parentFolderId', "parentFolderId",
        'staticDataBytes', COALESCE(length("staticData"::text),0),
        'nodes', nodes
    ) ORDER BY name) FROM workflow_entity;"""
)
if raw.startswith("ERR"):
    raise SystemExit(raw)

workflows_raw = json.loads(raw)

last = json.loads(
    psql(
        """SELECT COALESCE(json_agg(json_build_object(
            'name', name, 'last', last, 'count', count, 'errors', errors
        )), '[]'::json)
        FROM (
          SELECT w.name,
                 MAX(e."startedAt")::text AS last,
                 COUNT(e.id) AS count,
                 COUNT(*) FILTER (WHERE e.status IS NOT NULL AND e.status <> 'success') AS errors
          FROM workflow_entity w
          LEFT JOIN execution_entity e ON e."workflowId" = w.id
          GROUP BY w.name
        ) s;"""
    )
    or "[]"
)
last_map = {row["name"]: row for row in last}

folders = json.loads(psql("SELECT COALESCE(json_object_agg(id, name), '{}'::json) FROM folder;") or "{}")
tags = json.loads(
    psql(
        """SELECT COALESCE(json_object_agg(name, tags), '{}'::json) FROM (
             SELECT w.name, COALESCE(string_agg(t.name, ','), '') AS tags
             FROM workflow_entity w
             LEFT JOIN workflows_tags wt ON wt."workflowId" = w.id
             LEFT JOIN tag_entity t ON t.id = wt."tagId"
             GROUP BY w.name
           ) s;"""
    )
    or "{}"
)
creds = json.loads(
    psql("SELECT COALESCE(json_agg(json_build_object('name', name, 'type', type) ORDER BY name), '[]'::json) FROM credentials_entity;")
    or "[]"
)

hardcoded = []
telegram = []
openai = []
http = []
workflows = []
for wf in workflows_raw:
    nodes = wf.get("nodes") or []
    types = []
    trigger = "none"
    code_chars = 0
    for n in nodes:
        ntype = n.get("type") or ""
        types.append(ntype)
        nname = n.get("name") or ""
        params = json.dumps(n.get("parameters") or {}, ensure_ascii=False)
        snippet = params
        if SECRET_RE.search(snippet):
            # ignore $vars interpolations
            if "$vars" not in snippet and "{{" not in snippet:
                hardcoded.append(wf["name"])
        low = ntype.lower()
        if "webhook" in low and trigger == "none":
            trigger = "webhook"
        elif ("scheduletrigger" in low or "n8n-nodes-base.schedule" in low) and trigger in {"none", "webhook"}:
            trigger = "schedule"
        if "telegram" in low:
            telegram.append(
                {
                    "workflow": wf["name"],
                    "active": bool(wf["active"]),
                    "node": nname,
                    "type": ntype,
                    "trigger": "trigger" in low,
                }
            )
            if "trigger" in low:
                trigger = "telegramTrigger"
        if "openai" in low:
            openai.append({"workflow": wf["name"], "node": nname, "type": ntype})
        if ntype == "n8n-nodes-base.httpRequest":
            url = str((n.get("parameters") or {}).get("url") or "")
            http.append({"workflow": wf["name"], "node": nname, "url": url[:180]})
        if ntype == "n8n-nodes-base.code":
            code_chars += len(str((n.get("parameters") or {}).get("jsCode") or ""))
    stats = last_map.get(wf["name"], {})
    name = wf["name"]
    workflows.append(
        {
            "id": wf["id"],
            "name": name,
            "active": bool(wf["active"]),
            "archived": bool(wf["archived"]),
            "trigger": trigger,
            "trigger_count": wf.get("triggerCount"),
            "node_count": len(nodes),
            "node_types": sorted(set(types)),
            "code_chars": code_chars,
            "updated_at": wf.get("updatedAt"),
            "created_at": wf.get("createdAt"),
            "folder": folders.get(wf.get("parentFolderId") or "", "") or wf.get("parentFolderId"),
            "tags": tags.get(name, ""),
            "static_data_bytes": wf.get("staticDataBytes"),
            "homestead_related": name.upper().startswith("HOMESTEAD"),
            "last_execution": stats.get("last") or "",
            "execution_count": stats.get("count"),
            "error_count": stats.get("errors"),
        }
    )

oldest = psql('SELECT json_build_object(\'min\', MIN("startedAt")::text, \'max\', MAX("startedAt")::text) FROM execution_entity;')
status = psql("SELECT COALESCE(json_object_agg(status, cnt), '{}'::json) FROM (SELECT status, COUNT(*) cnt FROM execution_entity GROUP BY 1) s;")
binary = psql("SELECT COUNT(*) FROM binary_data;")
projects = psql("SELECT COALESCE(json_agg(json_build_object('id', id, 'name', name, 'type', type)), '[]'::json) FROM project;")

out = {
    "workflows": workflows,
    "telegram_nodes": telegram,
    "openai_nodes": openai,
    "http_urls": http,
    "credentials": creds,
    "hardcoded_secret_workflows": sorted(set(hardcoded)),
    "hardcoded_secret_count": len(hardcoded),
    "execution_window": json.loads(oldest) if oldest and not oldest.startswith("ERR") else oldest,
    "execution_status": json.loads(status) if status and not status.startswith("ERR") else status,
    "binary_data_rows": binary,
    "folders": folders,
    "projects": json.loads(projects) if projects and not projects.startswith("ERR") else projects,
}
print(json.dumps(out, indent=2, ensure_ascii=False))
open("/tmp/n8n-master-audit-inventory2.json", "w", encoding="utf-8").write(json.dumps(out, indent=2, ensure_ascii=False))
