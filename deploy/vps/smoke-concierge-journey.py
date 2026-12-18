#!/usr/bin/env python3
import json
import os
import subprocess

BASE = "http://127.0.0.1:3091"
jar = "/tmp/hs-journey-cookies.txt"
try:
    os.remove(jar)
except FileNotFoundError:
    pass


def say(msg: str) -> dict:
    body = json.dumps({"message": msg}, ensure_ascii=False)
    out = subprocess.check_output(
        [
            "curl",
            "-sS",
            "-m",
            "90",
            "-c",
            jar,
            "-b",
            jar,
            "-H",
            "content-type: application/json",
            "-H",
            f"origin: {BASE}",
            "-X",
            "POST",
            f"{BASE}/api/concierge/chat",
            "--data-binary",
            body,
        ],
        text=True,
    )
    cleaned = "".join(ch if (ord(ch) >= 32 or ch in "\n\t") else " " for ch in out)
    d = json.loads(cleaned)
    reply = (d.get("reply") or "").replace("\n", " ")[:280]
    print(f"U: {msg}")
    print(f"A: {reply}")
    print("meta:", d.get("status"), d.get("leadId"), (d.get("turnId") or "")[:8], d.get("n8nExecutionId"))
    chips = d.get("chips") or []
    if chips:
        print("chips:", [c if isinstance(c, str) else c.get("label") or c for c in chips[:6]])
    print("---")
    return d


print("=== JOURNEY create+book+reschedule+cancel ===")
say("Hola")
say("Tengo una fuga debajo del lavamanos en el baño")
d = say("Soy Journey Vps3, teléfono 65556603, estoy en El Cangrejo")
lead = d.get("leadId") or ""
say("quiero ver horarios disponibles")
say("el primero")
say("quiero reprogramar la cita")
say("el segundo")
d = say("cancela la cita")
print("CANCEL_ASK_HINT:", "confirm" in (d.get("reply") or "").lower() or "cancel" in (d.get("reply") or "").lower())
d = say("sí, confirma")
lead = lead or d.get("leadId") or ""
print("LEAD", lead)

inspect = r"""
const Database=require('better-sqlite3');
const lead=process.argv[1];
const db=new Database('/app/data/homestead.sqlite',{readonly:true});
const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>r.name);
console.log('TABLES', tables.filter(t=>/request|appoint|outbox|push|service/i.test(t)).join(','));
const sr=db.prepare('SELECT * FROM service_requests WHERE public_id=?').get(lead);
console.log('SR', JSON.stringify(sr && {public_id:sr.public_id,status:sr.status,phone:sr.phone,service:sr.service}));
let ap=[];
for (const sql of [
  'SELECT * FROM appointments WHERE request_public_id=? ORDER BY rowid DESC LIMIT 5',
  'SELECT a.* FROM appointments a JOIN service_requests s ON s.id=a.service_request_id WHERE s.public_id=? ORDER BY a.rowid DESC LIMIT 5'
]) {
  try { ap=db.prepare(sql).all(lead); if(ap.length) break; } catch(e) {}
}
console.log('APPTS', JSON.stringify(ap).slice(0,1800));
for (const t of tables.filter(x=>/outbox/i.test(x))) {
  try {
    const rows=db.prepare('SELECT * FROM '+t+' ORDER BY rowid DESC LIMIT 40').all();
    const hit=rows.filter(r=>JSON.stringify(r).includes(lead)).slice(0,6);
    console.log('OUTBOX', t, 'hits', hit.length, JSON.stringify(hit).slice(0,1000));
  } catch(e) { console.log('OUTBOX_ERR', t, e.message); }
}
"""
print(
    subprocess.check_output(
        ["docker", "exec", "-w", "/app", "homestead_web", "node", "-e", inspect, lead],
        text=True,
    )
)
print("JOURNEY_DONE")
