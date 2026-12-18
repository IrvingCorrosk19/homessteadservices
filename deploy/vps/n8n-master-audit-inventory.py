#!/usr/bin/env python3
"""Read-only n8n + Homestead inventory. No secrets, no mutations."""
from __future__ import annotations

import json
import os
import re
import sqlite3
import subprocess
import sys
from collections import defaultdict
from datetime import datetime, timezone

SECRET_RE = re.compile(
    r"(?i)(sk-[A-Za-z0-9]{10,}|[0-9]{8,10}:[A-Za-z0-9_-]{30,}|postgres://[^\\s]+|mysql://[^\\s]+)"
)
SAFE_ENV = {
    "GENERIC_TIMEZONE",
    "TZ",
    "N8N_HOST",
    "N8N_PROTOCOL",
    "N8N_PORT",
    "WEBHOOK_URL",
    "N8N_EDITOR_BASE_URL",
    "EXECUTIONS_MODE",
    "EXECUTIONS_DATA_PRUNE",
    "EXECUTIONS_DATA_MAX_AGE",
    "EXECUTIONS_DATA_PRUNE_MAX_COUNT",
    "EXECUTIONS_DATA_SAVE_ON_ERROR",
    "EXECUTIONS_DATA_SAVE_ON_SUCCESS",
    "EXECUTIONS_DATA_SAVE_MANUAL_EXECUTIONS",
    "N8N_LOG_LEVEL",
    "N8N_ENCRYPTION_KEY",
    "QUEUE_BULL_REDIS_HOST",
    "N8N_RUNNERS_ENABLED",
    "N8N_BLOCK_ENV_ACCESS_IN_NODE",
    "DB_TYPE",
    "DB_POSTGRESDB_DATABASE",
    "DB_POSTGRESDB_HOST",
    "NODE_ENV",
}


def run(cmd, timeout=60):
    try:
        out = subprocess.check_output(cmd, text=True, stderr=subprocess.STDOUT, timeout=timeout)
        return out.strip()
    except subprocess.CalledProcessError as exc:
        return f"ERR:{exc.returncode}:{exc.output[-400:]}"
    except Exception as exc:
        return f"ERR:{type(exc).__name__}:{exc}"


def psql(sql, timeout=45):
    return run(
        ["docker", "exec", "n8n_postgres", "psql", "-U", "n8nuser", "-d", "n8n", "-t", "-A", "-F", "\t", "-c", sql],
        timeout=timeout,
    )


def redact(value: str) -> str:
    if not value:
        return ""
    return SECRET_RE.sub("[REDACTED]", value)


def env_map(container: str) -> dict[str, str]:
    raw = run(["docker", "exec", container, "printenv"])
    result = {}
    for line in raw.splitlines():
        if "=" not in line:
            continue
        key, _, val = line.partition("=")
        result[key] = val
    return result


report: dict = {
    "generated_at": datetime.now(timezone.utc).isoformat(),
    "n8n": {},
    "workflows": [],
    "webhooks": [],
    "telegram_nodes": [],
    "openai_nodes": [],
    "credentials": [],
    "variables": [],
    "executions": {},
    "failed_executions": [],
    "hardcoded_secrets": {"found": False, "count": 0, "locations": []},
    "static_data": [],
    "homestead_sqlite": {},
    "telegram_webhook": {},
    "health": {},
}

# Version / deployment
inspect = run(["docker", "inspect", "n8n_n8n", "--format", "{{.Config.Image}}|{{.Created}}|{{.HostConfig.RestartPolicy.Name}}"])
image, created, restart = (inspect.split("|") + ["", "", ""])[:3]
n8n_env = env_map("n8n_n8n")
safe_env = {}
for key in sorted(n8n_env):
    if key in SAFE_ENV:
        if key in {"N8N_ENCRYPTION_KEY", "QUEUE_BULL_REDIS_HOST"} and n8n_env[key]:
            safe_env[key] = "SET"
        else:
            safe_env[key] = n8n_env[key]
    elif any(x in key.upper() for x in ("PASS", "SECRET", "TOKEN", "KEY", "AUTH")):
        safe_env[key] = "SET" if n8n_env[key] else "EMPTY"
report["n8n"] = {
    "image": image,
    "created": created,
    "restart_policy": restart,
    "cli_version": run(["docker", "exec", "-u", "node", "n8n_n8n", "n8n", "--version"]),
    "healthz": run(["docker", "exec", "n8n_n8n", "wget", "-qO-", "http://localhost:5678/healthz"]),
    "safe_env": safe_env,
    "compose_dir": run(
        ["docker", "inspect", "n8n_n8n", "--format", '{{index .Config.Labels "com.docker.compose.project.working_dir"}}']
    ),
    "compose_project": run(
        ["docker", "inspect", "n8n_n8n", "--format", '{{index .Config.Labels "com.docker.compose.project"}}']
    ),
}

# Tables
report["n8n"]["tables"] = [
    line for line in psql("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY 1;").splitlines() if line
]

# Variables (names only)
try:
    vars_raw = psql("SELECT key FROM variables_entity ORDER BY key;")
    report["variables"] = [line for line in vars_raw.splitlines() if line and not line.startswith("ERR")]
except Exception:
    report["variables"] = ["query_failed"]

# Credentials names/types only
cred_sql = """SELECT id, name, type FROM credentials_entity ORDER BY name;"""
for line in psql(cred_sql).splitlines():
    if not line or line.startswith("ERR"):
        continue
    parts = line.split("\t")
    if len(parts) >= 3:
        report["credentials"].append({"id": parts[0][:12] + "…", "name": parts[1], "type": parts[2]})

# Workflows
wf_sql = """
SELECT id::text, name, active::text,
       COALESCE(jsonb_array_length(nodes), 0)::text,
       LEFT(COALESCE(updated_at::text, ''), 32),
       LEFT(COALESCE(created_at::text, ''), 32),
       COALESCE(jsonb_typeof(static_data), 'null')
FROM workflow_entity
ORDER BY name;
"""
wf_raw = psql(wf_sql)
if wf_raw.startswith("ERR"):
    wf_sql = """
    SELECT id::text, name, active::text, '0', COALESCE(updated_at::text,''), COALESCE(created_at::text,''), 'unknown'
    FROM workflow_entity ORDER BY name;
    """
    wf_raw = psql(wf_sql)

workflows = []
for line in wf_raw.splitlines():
    if not line or line.startswith("ERR"):
        continue
    parts = line.split("\t")
    if len(parts) < 3:
        continue
    workflows.append(
        {
            "id": parts[0],
            "name": parts[1],
            "active": parts[2].lower() in {"t", "true", "1"},
            "node_count": int(parts[3]) if len(parts) > 3 and parts[3].isdigit() else None,
            "updated_at": parts[4] if len(parts) > 4 else "",
            "created_at": parts[5] if len(parts) > 5 else "",
            "static_data": parts[6] if len(parts) > 6 else "",
        }
    )

# Node types / telegram / openai / triggers
node_sql = """
SELECT w.id::text, w.name, w.active::text, n->>'name', n->>'type',
       COALESCE((n->'credentials')::text, ''),
       COALESCE(n->'parameters'->>'path', '')
FROM workflow_entity w,
LATERAL jsonb_array_elements(w.nodes) n;
"""
nodes_raw = psql(node_sql)
if nodes_raw.startswith("ERR"):
    node_sql = """
    SELECT w.id::text, w.name, w.active::text, n->>'name', n->>'type', '', ''
    FROM workflow_entity w, LATERAL jsonb_array_elements(w.nodes) n;
    """
    nodes_raw = psql(node_sql)

nodes_by_wf = defaultdict(list)
hardcoded = []
for line in nodes_raw.splitlines():
    if not line or line.startswith("ERR"):
        continue
    parts = line.split("\t")
    if len(parts) < 5:
        continue
    wf_id, wf_name, active, node_name, node_type = parts[:5]
    creds = parts[5] if len(parts) > 5 else ""
    extra = parts[6] if len(parts) > 6 else ""
    nodes_by_wf[wf_id].append(
        {
            "name": node_name,
            "type": node_type,
            "has_credentials": bool(creds and creds not in {"", "null"}),
            "extra": extra[:80],
        }
    )
    low = (node_type or "").lower()
    blob = " ".join(parts)
    if SECRET_RE.search(blob) and "$vars" not in blob and "{{" not in blob:
        hardcoded.append({"workflow": wf_name, "node": node_name, "kind": "node_field"})
    if "telegram" in low:
        report["telegram_nodes"].append(
            {
                "workflow": wf_name,
                "active": active.lower() in {"t", "true", "1"},
                "node": node_name,
                "type": node_type,
                "looks_like_trigger": "trigger" in low,
            }
        )
    if "openai" in low or "openAi" in node_type:
        report["openai_nodes"].append({"workflow": wf_name, "node": node_name, "type": node_type})

# Scan full nodes JSON for hardcoded secrets (count only)
scan = psql("SELECT name, nodes::text FROM workflow_entity;")
scan_count = 0
scan_hits = []
for line in scan.splitlines():
    if not line or line.startswith("ERR"):
        continue
    # split only first tab
    if "\t" not in line:
        continue
    name, nodes = line.split("\t", 1)
    matches = SECRET_RE.findall(nodes)
    # Ignore $vars interpolations that might match poorly
    real = []
    for m in matches:
        if "$vars" in nodes[max(0, nodes.find(m) - 40) : nodes.find(m) + 40]:
            continue
        if "{{" in nodes[max(0, nodes.find(m) - 20) : nodes.find(m) + 20]:
            continue
        real.append("present")
    if real:
        scan_count += len(real)
        scan_hits.append(name)
report["hardcoded_secrets"] = {
    "found": scan_count > 0,
    "count": scan_count,
    "locations": scan_hits,
}

# Webhooks
wh_raw = psql('SELECT "webhookPath", method, "workflowId"::text FROM webhook_entity ORDER BY 1;')
if wh_raw.startswith("ERR"):
    wh_raw = psql("SELECT webhookpath, method, workflowid::text FROM webhook_entity ORDER BY 1;")
for line in wh_raw.splitlines():
    if not line or line.startswith("ERR"):
        continue
    parts = line.split("\t")
    if len(parts) >= 3:
        report["webhooks"].append({"path": parts[0], "method": parts[1], "workflow_id": parts[2]})

# Executions — schema varies
exec_count = psql("SELECT COUNT(*) FROM execution_entity;")
report["executions"]["total"] = exec_count
# Try status grouping
status_sql = """
SELECT COALESCE(status::text, finished::text, 'unknown'), COUNT(*)
FROM execution_entity
GROUP BY 1
ORDER BY 2 DESC;
"""
status_raw = psql(status_sql)
report["executions"]["by_status"] = []
for line in status_raw.splitlines():
    if not line or line.startswith("ERR"):
        continue
    parts = line.split("\t")
    if len(parts) == 2:
        report["executions"]["by_status"].append({"status": parts[0], "count": int(parts[1]) if parts[1].isdigit() else parts[1]})

per_wf_sql = """
SELECT w.name, COUNT(*)::text,
       COUNT(*) FILTER (WHERE e.status::text ILIKE '%error%' OR e.status::text ILIKE '%crashed%' OR (e.finished = true AND e.status IS NULL AND e.stopped_at IS NOT NULL))::text
FROM execution_entity e
JOIN workflow_entity w ON w.id = e."workflowId"
GROUP BY w.name
ORDER BY COUNT(*) DESC;
"""
per = psql(per_wf_sql)
if per.startswith("ERR"):
    per_wf_sql = """
    SELECT w.name, COUNT(*)::text, 'n/a'
    FROM execution_entity e
    JOIN workflow_entity w ON w.id = e."workflowId"
    GROUP BY w.name
    ORDER BY COUNT(*) DESC;
    """
    per = psql(per_wf_sql)
report["executions"]["by_workflow"] = []
by_wf_map = {}
for line in per.splitlines():
    if not line or line.startswith("ERR"):
        continue
    parts = line.split("\t")
    if len(parts) >= 2:
        row = {"name": parts[0], "executions": parts[1], "errors": parts[2] if len(parts) > 2 else "n/a"}
        report["executions"]["by_workflow"].append(row)
        by_wf_map[parts[0]] = row

failed_sql = """
SELECT w.name, LEFT(COALESCE(e.started_at::text, e."startedAt"::text, ''), 32), COALESCE(e.status::text,'')
FROM execution_entity e
JOIN workflow_entity w ON w.id = e."workflowId"
WHERE e.status::text ILIKE '%error%' OR e.status::text ILIKE '%crashed%'
ORDER BY e.started_at DESC NULLS LAST
LIMIT 25;
"""
failed = psql(failed_sql)
if not failed.startswith("ERR"):
    for line in failed.splitlines():
        if not line:
            continue
        parts = line.split("\t")
        report["failed_executions"].append(
            {"workflow": parts[0], "started": parts[1] if len(parts) > 1 else "", "status": parts[2] if len(parts) > 2 else ""}
        )

# Last execution per workflow
last_sql = """
SELECT w.name, MAX(COALESCE(e.started_at, e."startedAt"))::text
FROM workflow_entity w
LEFT JOIN execution_entity e ON e."workflowId" = w.id
GROUP BY w.name;
"""
last_raw = psql(last_sql)
last_map = {}
if not last_raw.startswith("ERR"):
    for line in last_raw.splitlines():
        if not line:
            continue
        parts = line.split("\t")
        if len(parts) >= 2:
            last_map[parts[0]] = parts[1]

# Static data size (not contents)
sd_sql = """
SELECT name, COALESCE(length(static_data::text),0)::text
FROM workflow_entity
WHERE static_data IS NOT NULL AND static_data::text NOT IN ('null','{}','');
"""
sd = psql(sd_sql)
for line in sd.splitlines():
    if not line or line.startswith("ERR"):
        continue
    parts = line.split("\t")
    if len(parts) == 2:
        report["static_data"].append({"workflow": parts[0], "bytes": int(parts[1]) if parts[1].isdigit() else parts[1], "class": "SHOULD REVIEW"})

for wf in workflows:
    nodes = nodes_by_wf.get(wf["id"], [])
    types = [n["type"] for n in nodes]
    trigger = "unknown"
    for t in types:
        tl = t.lower()
        if "webhook" in tl:
            trigger = "webhook"
            break
        if "schedule" in tl or "cron" in tl or "interval" in tl:
            trigger = "schedule"
            break
        if "telegram" in tl and "trigger" in tl:
            trigger = "telegramTrigger"
            break
        if "trigger" in tl:
            trigger = t.split(".")[-1]
    name_l = wf["name"].lower()
    hs = name_l.startswith("homestead") or "homestead" in name_l
    stats = by_wf_map.get(wf["name"], {})
    wf.update(
        {
            "trigger": trigger,
            "node_types": sorted(set(types)),
            "homestead_related": hs,
            "last_execution": last_map.get(wf["name"], ""),
            "execution_count": stats.get("executions"),
            "error_count": stats.get("errors"),
            "purpose": "",
        }
    )
    report["workflows"].append(wf)

# Homestead sqlite live (counts only, no PII)
try:
    db = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
    db.row_factory = sqlite3.Row
    counts = {}
    for table in [
        "service_requests",
        "revenue_appointments",
        "revenue_leads",
        "content_jobs",
        "concierge_conversations",
        "concierge_intelligence",
        "service_request_messages",
    ]:
        try:
            counts[table] = db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
        except Exception:
            counts[table] = None
    appts = []
    try:
        for row in db.execute(
            "SELECT appointment_id, date, start_time, status, source FROM revenue_appointments ORDER BY date, start_time"
        ):
            appts.append(dict(row))
    except Exception:
        pass
    overlap = []
    try:
        for row in db.execute(
            """
            SELECT date, start_time, COUNT(*) AS n
            FROM revenue_appointments
            WHERE status NOT IN ('CANCELLED','COMPLETED')
            GROUP BY date, start_time
            HAVING COUNT(*) > 1
            """
        ):
            overlap.append(dict(row))
    except Exception:
        pass
    msgs = []
    try:
        for row in db.execute(
            """
            SELECT channel, status, COUNT(*) n
            FROM service_request_messages
            GROUP BY 1, 2
            """
        ):
            msgs.append(dict(row))
    except Exception:
        pass
    report["homestead_sqlite"] = {
        "counts": counts,
        "appointments_sanitized": appts,
        "overlapping_slots": overlap,
        "request_messages": msgs,
    }
    db.close()
except Exception as exc:
    report["homestead_sqlite"] = {"error": type(exc).__name__}

# Telegram webhook info via homestead container (token never printed)
tg = run(
    [
        "docker",
        "exec",
        "homestead_web",
        "node",
        "-e",
        """
const token=process.env.TELEGRAM_BOT_TOKEN||'';
if(!token){console.log(JSON.stringify({ok:false,reason:'no_token'}));process.exit(0)}
fetch('https://api.telegram.org/bot'+token+'/getWebhookInfo').then(r=>r.json()).then(j=>{
  const r=j.result||{};
  console.log(JSON.stringify({
    ok:j.ok,
    url:r.url||'',
    pending_update_count:r.pending_update_count,
    has_custom_certificate:r.has_custom_certificate,
    last_error_date:r.last_error_date||null,
    last_error_message:r.last_error_message||null,
    max_connections:r.max_connections||null,
    ip_address:r.ip_address||null
  }));
}).catch(e=>console.log(JSON.stringify({ok:false,reason:e.name})));
""",
    ],
    timeout=25,
)
try:
    report["telegram_webhook"] = json.loads(tg)
except Exception:
    report["telegram_webhook"] = {"raw": redact(tg)[:300]}

# Homestead env flags (boolean-ish, no secrets)
hs_env = env_map("homestead_web")
flag_keys = [
    "AI_CONCIERGE_ENABLED",
    "AI_CONCIERGE_DRY_RUN",
    "AI_CONCIERGE_CREATE_LEADS",
    "CONTENT_STUDIO_ENABLED",
    "CONTENT_MODE",
    "CONTENT_DRY_RUN",
    "CONTENT_TIMEZONE",
    "REVENUE_ENGINE_ENABLED",
    "REVENUE_ENGINE_DRY_RUN",
    "REVENUE_BRIEFING_SEND",
    "AUTO_FOLLOW_UP",
    "APPOINTMENT_REMINDER_ENABLED",
    "APPOINTMENT_REMINDER_OFFSETS",
    "HOT_LEAD_ATTENTION_MINUTES",
    "MARKETING_INTELLIGENCE_SHADOW",
    "MARKETING_INTELLIGENCE_DRY_RUN",
    "OPENAI_TEXT_MODEL",
    "OPENAI_IMAGE_MODEL",
    "OPENAI_CONCIERGE_MODEL",
    "HOMESTEAD_TIMEZONE",
    "N8N_HOMESTEAD_WEBHOOK_URL",
]
flags = {}
for key in flag_keys:
    val = hs_env.get(key, "")
    if key == "N8N_HOMESTEAD_WEBHOOK_URL":
        flags[key] = val.split("?")[0] if val else "EMPTY"
    else:
        flags[key] = val if val else "EMPTY"
flags["OPENAI_API_KEY"] = "SET" if hs_env.get("OPENAI_API_KEY") else "EMPTY"
flags["TELEGRAM_BOT_TOKEN"] = "SET" if hs_env.get("TELEGRAM_BOT_TOKEN") else "EMPTY"
flags["N8N_HOMESTEAD_WEBHOOK_SECRET"] = "SET" if hs_env.get("N8N_HOMESTEAD_WEBHOOK_SECRET") else "EMPTY"
flags["HOMESTEAD_TELEGRAM_ADMIN_CHAT_IDS_COUNT"] = str(
    len([x for x in hs_env.get("HOMESTEAD_TELEGRAM_ADMIN_CHAT_IDS", "").split(",") if x.strip()])
)
report["homestead_flags"] = flags

print(json.dumps(report, indent=2, ensure_ascii=False))
out = os.environ.get("AUDIT_OUT")
if out:
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(report, fh, indent=2, ensure_ascii=False)
        fh.write("\n")
