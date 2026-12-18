#!/usr/bin/env python3
import json
import subprocess
import time
import urllib.request

BASE = "http://127.0.0.1:3091"
conversation_id = ""


def say(msg: str) -> dict:
    global conversation_id
    payload = {"message": msg}
    if conversation_id:
        payload["conversationId"] = conversation_id
    req = urllib.request.Request(
        f"{BASE}/api/concierge/chat",
        data=json.dumps(payload).encode(),
        headers={"content-type": "application/json", "origin": BASE},
    )
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            d = json.loads(r.read().decode())
    except Exception as e:
        body = e.read().decode() if hasattr(e, "read") else str(e)
        print("U:", msg)
        print("ERR:", body[:240])
        time.sleep(2)
        return {}
    if d.get("conversationId"):
        conversation_id = d["conversationId"]
    print("U:", msg)
    print("A:", (d.get("reply") or "").replace("\n", " ")[:240])
    print("meta:", d.get("status"), d.get("leadId"), "cid", (conversation_id or "")[:8], "exec", d.get("n8nExecutionId"))
    time.sleep(1.2)
    return d


print("=== FULL JOURNEY VPS n8n (conversationId bind) ===")
say("Hola")
say("Tengo una fuga debajo del lavamanos en el baño")
d = say("Me llamo Nora Journey, teléfono 65556621, estoy en Betania")
if "dejo creada" in (d.get("reply") or "").lower() or "registrar" in (d.get("reply") or "").lower():
    d = say("sí, créala")
lead = d.get("leadId") or ""
say("quiero ver horarios disponibles")
say("el primero")
say("quiero reprogramar la cita")
say("el segundo")
d = say("cancela la cita")
print("CANCEL_PROMPT:", (d.get("reply") or "")[:180])
d = say("sí")
lead = lead or d.get("leadId") or ""
print("LEAD", lead, "CID", conversation_id)

inspect = r"""
const Database=require('better-sqlite3');
const lead=process.argv[1];
const db=new Database('/app/data/homestead.sqlite',{readonly:true});
const sr=db.prepare('SELECT public_id,status,phone,service FROM service_requests WHERE public_id=?').get(lead);
console.log('SR', JSON.stringify(sr));
let ap=[];
for (const sql of [
  'SELECT * FROM appointments WHERE request_public_id=? ORDER BY rowid DESC LIMIT 5',
  'SELECT a.* FROM appointments a JOIN service_requests s ON s.id=a.service_request_id WHERE s.public_id=? ORDER BY a.rowid DESC LIMIT 5',
  'SELECT * FROM revenue_appointments ORDER BY rowid DESC LIMIT 8'
]) {
  try {
    ap = sql.includes('ORDER BY rowid DESC LIMIT 8') ? db.prepare(sql).all() : db.prepare(sql).all(lead);
    if (ap.length) {
      const hit = ap.filter(r => JSON.stringify(r).includes(lead));
      console.log('APPTS', JSON.stringify(hit.length?hit:ap).slice(0,1500));
      break;
    }
  } catch(e) { console.log('AP_TRY_ERR', e.message.slice(0,80)); }
}
for (const t of ['automation_outbox','control_push_outbox']) {
  try {
    const rows=db.prepare('SELECT event_type,status,correlation_id FROM '+t+' WHERE correlation_id=? OR payload_json LIKE ? ORDER BY rowid DESC LIMIT 10').all(lead,'%'+lead+'%');
    console.log(t, JSON.stringify(rows));
  } catch(e) { console.log(t, e.message); }
}
"""
if lead:
    print(subprocess.check_output(["docker", "exec", "-w", "/app", "homestead_web", "node", "-e", inspect, lead], text=True))
print("JOURNEY_DONE")
