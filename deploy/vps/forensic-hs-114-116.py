#!/usr/bin/env python3
"""Read-only forensic dump for HS-2026-000114/115/116. Does not mutate."""
import json
import sqlite3

db = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
db.row_factory = sqlite3.Row


def cols(table):
    try:
        return [r["name"] for r in db.execute(f"PRAGMA table_info({table})")]
    except Exception:
        return []


def rows(sql, params=()):
    try:
        return [dict(r) for r in db.execute(sql, params)]
    except Exception as exc:
        return [{"_error": str(exc), "_sql": sql}]


ids = ("HS-2026-000114", "HS-2026-000115", "HS-2026-000116")
schema = {
    "service_requests": cols("service_requests"),
    "revenue_appointments": cols("revenue_appointments"),
    "automation_outbox": cols("automation_outbox"),
    "revenue_leads": cols("revenue_leads"),
    "concierge_conversations": cols("concierge_conversations"),
    "concierge_messages": cols("concierge_messages"),
    "concierge_events": cols("concierge_events"),
    "revenue_events": cols("revenue_events"),
}

sr_cols = schema["service_requests"]
sr_select = ", ".join(sr_cols) if sr_cols else "public_id"
out = {"schema": schema, "service_requests": [], "appointments": [], "outbox": [], "leads": [], "messages": [], "conversations": [], "events": [], "revenue_events": []}

for pid in ids:
    out["service_requests"].extend(rows(f"SELECT {sr_select} FROM service_requests WHERE public_id=?", (pid,)))
    ap_cols = schema["revenue_appointments"]
    if ap_cols:
        lead_col = "lead_id" if "lead_id" in ap_cols else ("request_id" if "request_id" in ap_cols else None)
        if lead_col:
            out["appointments"].extend(rows(f"SELECT {', '.join(ap_cols)} FROM revenue_appointments WHERE {lead_col}=?", (pid,)))
    ob_cols = schema["automation_outbox"]
    if ob_cols:
        like_cols = [c for c in ob_cols if c in ("correlation_id", "payload", "body", "event_key", "idempotency_key")]
        wheres = []
        params = []
        if "correlation_id" in ob_cols:
            wheres.append("correlation_id=?")
            params.append(pid)
        for c in like_cols:
            if c != "correlation_id":
                wheres.append(f"{c} LIKE ?")
                params.append("%" + pid + "%")
        if not wheres:
            wheres = ["1=0"]
        out["outbox"].extend(rows(f"SELECT {', '.join(ob_cols)} FROM automation_outbox WHERE {' OR '.join(wheres)}", tuple(params)))
    ld_cols = schema["revenue_leads"]
    if ld_cols:
        idc = "lead_id" if "lead_id" in ld_cols else "public_id"
        out["leads"].extend(rows(f"SELECT {', '.join(ld_cols)} FROM revenue_leads WHERE {idc}=?", (pid,)))
    if schema["revenue_events"]:
        ev = schema["revenue_events"]
        key = "lead_id" if "lead_id" in ev else ("entity_id" if "entity_id" in ev else None)
        if key:
            out["revenue_events"].extend(rows(f"SELECT {', '.join(ev)} FROM revenue_events WHERE {key}=?", (pid,)))

# conversations via messages
conv_ids = set()
msg_cols = schema["concierge_messages"]
if msg_cols and "body" in msg_cols:
    cid_col = "conversation_id" if "conversation_id" in msg_cols else "conversationId"
    for pid in ids:
        for rec in rows(f"SELECT DISTINCT {cid_col} AS conversation_id FROM concierge_messages WHERE body LIKE ?", ("%" + pid + "%",)):
            if rec.get("conversation_id"):
                conv_ids.add(rec["conversation_id"])
# also from leads
for rec in out["leads"]:
    for k, v in rec.items():
        if "conversation" in k and v:
            conv_ids.add(v)

out["conversation_ids"] = sorted(str(x) for x in conv_ids)
cc_cols = schema["concierge_conversations"]
id_col = "id" if cc_cols and "id" in cc_cols else ("conversation_id" if cc_cols and "conversation_id" in cc_cols else None)
for cid in out["conversation_ids"]:
    if id_col:
        out["conversations"].extend(rows(f"SELECT {', '.join(cc_cols)} FROM concierge_conversations WHERE {id_col}=?", (cid,)))
    if msg_cols:
        cidc = "conversation_id" if "conversation_id" in msg_cols else id_col
        out["messages"].extend(rows(f"SELECT {', '.join(msg_cols)} FROM concierge_messages WHERE {cidc}=? ORDER BY rowid", (cid,)))
    ev_cols = schema["concierge_events"]
    if ev_cols:
        cidc = "conversation_id" if "conversation_id" in ev_cols else id_col
        out["events"].extend(rows(f"SELECT {', '.join(ev_cols)} FROM concierge_events WHERE {cidc}=? ORDER BY rowid", (cid,)))

out["counters"] = rows("SELECT * FROM request_counters")

# compact large json fields
for rec in out["conversations"]:
    for k in list(rec.keys()):
        if isinstance(rec[k], str) and len(rec[k]) > 2500:
            rec[k] = rec[k][:2500] + "...TRUNCATED"
for rec in out["messages"]:
    for k in list(rec.keys()):
        if isinstance(rec[k], str) and len(rec[k]) > 1200:
            rec[k] = rec[k][:1200] + "...TRUNCATED"

print(json.dumps(out, ensure_ascii=False, default=str))
