#!/usr/bin/env python3
"""Read-only forensic from cleanup backup. Does not mutate live DB."""
import json
import sqlite3
from pathlib import Path

backup_root = Path("/opt/backups/homestead-cleanup-20260901-042422")
candidates = list(backup_root.rglob("*.sqlite")) + list(backup_root.rglob("homestead.sqlite"))
print("BACKUP_FILES", json.dumps([str(p) for p in candidates]))

ids = ("HS-2026-000114", "HS-2026-000115", "HS-2026-000116")

def dump(path):
    db = sqlite3.connect(str(path))
    db.row_factory = sqlite3.Row
    def rows(sql, params=()):
        try:
            return [dict(r) for r in db.execute(sql, params)]
        except Exception as exc:
            return [{"_error": str(exc)}]
    def cols(table):
        try:
            return [r["name"] for r in db.execute(f"PRAGMA table_info({table})")]
        except Exception:
            return []
    out = {"path": str(path), "requests": [], "appointments": [], "outbox": [], "leads": [], "messages": []}
    sr = cols("service_requests")
    if sr:
        for pid in ids:
            out["requests"].extend(rows(f"SELECT {', '.join(sr)} FROM service_requests WHERE public_id=?", (pid,)))
    ap = cols("revenue_appointments")
    if ap:
        lead_col = "lead_id" if "lead_id" in ap else None
        if lead_col:
            for pid in ids:
                out["appointments"].extend(rows(f"SELECT {', '.join(ap)} FROM revenue_appointments WHERE {lead_col}=?", (pid,)))
    ob = cols("automation_outbox")
    if ob:
        for pid in ids:
            wheres = []
            params = []
            if "correlation_id" in ob:
                wheres.append("correlation_id=?")
                params.append(pid)
            if "payload_json" in ob:
                wheres.append("payload_json LIKE ?")
                params.append("%" + pid + "%")
            if "idempotency_key" in ob:
                wheres.append("idempotency_key LIKE ?")
                params.append("%" + pid + "%")
            if wheres:
                out["outbox"].extend(rows(f"SELECT {', '.join(ob)} FROM automation_outbox WHERE {' OR '.join(wheres)}", tuple(params)))
    ld = cols("revenue_leads")
    if ld:
        for pid in ids:
            out["leads"].extend(rows(f"SELECT {', '.join(ld)} FROM revenue_leads WHERE lead_id=?", (pid,)))
    msg = cols("concierge_messages")
    conv_ids = set()
    if msg and "body" in msg:
        for pid in ids:
            for rec in rows("SELECT DISTINCT conversation_id FROM concierge_messages WHERE body LIKE ?", ("%" + pid + "%",)):
                if rec.get("conversation_id"):
                    conv_ids.add(rec["conversation_id"])
    out["conversation_ids"] = sorted(conv_ids)
    cc = cols("concierge_conversations")
    out["conversations"] = []
    out["events"] = []
    for cid in conv_ids:
        if cc:
            idc = "id" if "id" in cc else "conversation_id"
            recs = rows(f"SELECT {', '.join(cc)} FROM concierge_conversations WHERE {idc}=?", (cid,))
            for rec in recs:
                for k, v in list(rec.items()):
                    if isinstance(v, str) and len(v) > 3000:
                        rec[k] = v[:3000] + "...TRUNCATED"
            out["conversations"].extend(recs)
        if msg:
            recs = rows(f"SELECT {', '.join(msg)} FROM concierge_messages WHERE conversation_id=? ORDER BY id", (cid,))
            for rec in recs:
                if isinstance(rec.get("body"), str) and len(rec["body"]) > 1000:
                    rec["body"] = rec["body"][:1000] + "...TRUNCATED"
            out["messages"].extend(recs)
        ev = cols("concierge_events")
        if ev:
            out["events"].extend(rows(f"SELECT {', '.join(ev)} FROM concierge_events WHERE conversation_id=? ORDER BY id", (cid,)))
    # trim photos_json / facts
    for rec in out["requests"]:
        for k in ("photos_json", "facts_json"):
            if isinstance(rec.get(k), str) and len(rec[k]) > 800:
                rec[k] = rec[k][:800] + "...TRUNCATED"
    for rec in out["outbox"]:
        if isinstance(rec.get("payload_json"), str) and len(rec["payload_json"]) > 500:
            rec["payload_json"] = rec["payload_json"][:500] + "...TRUNCATED"
    for rec in out["leads"]:
        for k, v in list(rec.items()):
            if isinstance(v, str) and len(v) > 400:
                rec[k] = v[:400] + "...TRUNCATED"
    return out

all_out = []
for path in candidates:
    all_out.append(dump(path))
print(json.dumps(all_out, ensure_ascii=False, default=str))
