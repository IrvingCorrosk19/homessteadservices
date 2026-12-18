#!/usr/bin/env python3
import json
import subprocess
import sys

lead = sys.argv[1] if len(sys.argv) > 1 else ""
script = r"""
const Database=require('better-sqlite3');
const db=new Database('/app/data/homestead.sqlite',{readonly:true});
const lead=process.argv[1];
const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>r.name);
console.log('TABLES', tables.filter(t=>/request|appoint|outbox|push|service/i.test(t)).join(','));
const sr=db.prepare('SELECT public_id, status, phone, service, location FROM service_requests WHERE public_id=?').get(lead);
console.log('SR', JSON.stringify(sr));
const apCols=db.prepare('PRAGMA table_info(appointments)').all().map(c=>c.name);
console.log('AP_COLS', apCols.join(','));
let ap=[];
const candidates=[
  "SELECT * FROM appointments WHERE request_public_id=? ORDER BY rowid DESC LIMIT 5",
  "SELECT * FROM appointments WHERE service_request_public_id=? ORDER BY rowid DESC LIMIT 5",
  "SELECT a.* FROM appointments a JOIN service_requests s ON s.id=a.service_request_id WHERE s.public_id=? ORDER BY a.rowid DESC LIMIT 5",
];
for (const sql of candidates) {
  try { ap=db.prepare(sql).all(lead); if (ap.length) break; } catch(e) {}
}
console.log('APPTS', JSON.stringify(ap).slice(0,1500));
for (const t of tables.filter(x=>/outbox/i.test(x))) {
  try {
    const rows=db.prepare('SELECT * FROM '+t+' ORDER BY rowid DESC LIMIT 20').all();
    const hit=rows.filter(r=>JSON.stringify(r).includes(lead)).slice(0,6);
    console.log('OUTBOX', t, 'hits', hit.length, JSON.stringify(hit).slice(0,900));
  } catch(e) { console.log('OUTBOX_ERR', t, e.message); }
}
"""
out = subprocess.check_output(
    ["docker", "exec", "homestead_web", "node", "-e", script, lead],
    text=True,
)
print(out)
