#!/usr/bin/env python3
"""Read-only inspect HS-2026-000141 for architecture review. No mutations."""
import json
import re
import subprocess

LEAD = "HS-2026-000141"

SCRIPT = r"""
const Database=require('better-sqlite3');
const lead=process.argv[1];
const db=new Database('/app/data/homestead.sqlite',{readonly:true});
function scrub(s){
  if(s==null) return s;
  return String(s)
    .replace(/\b\+?507[\s-]?\d{3,4}[\s-]?\d{4}\b/g,'[phone]')
    .replace(/\b6\d{7}\b/g,'[phone]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[email]')
    .replace(/\b(Betania|Bethania|Paitilla|Cangrejo|Costa del Este|San Francisco|El Cangrejo)\b/gi,'[zona]')
    .replace(/\b(Me llamo|Soy)\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+){0,3}/gi,'$1 [nombre]');
}
const sr=db.prepare('SELECT * FROM service_requests WHERE public_id=?').get(lead);
if(!sr){ console.log(JSON.stringify({found:false,lead})); process.exit(0); }
const safeSr={
  public_id:sr.public_id, status:sr.status, service:sr.service,
  created_at:sr.created_at, updated_at:sr.updated_at||sr.created_at,
  has_phone:Boolean(sr.phone), has_name:Boolean(sr.name||sr.customer_name),
  summary:scrub((sr.summary||sr.description||sr.problem||'').slice(0,400)),
  conversation_id:sr.conversation_id||sr.concierge_conversation_id||null,
};
// find conversation by lead
let conv=null;
try{
  conv=db.prepare("SELECT id, created_at, updated_at, lead_public_id, substr(state_json,1,4000) state_json, substr(summary,1,400) summary, engine FROM concierge_conversations WHERE lead_public_id=? ORDER BY updated_at DESC LIMIT 1").get(lead);
}catch(e){
  try{ conv=db.prepare("SELECT id, created_at, updated_at, lead_public_id, substr(state_json,1,4000) state_json, substr(summary,1,400) summary FROM concierge_conversations WHERE lead_public_id=? ORDER BY updated_at DESC LIMIT 1").get(lead);}catch(_){}
}
let messages=[];
if(conv){
  messages=db.prepare("SELECT id, role, body, created_at FROM concierge_messages WHERE conversation_id=? ORDER BY id ASC LIMIT 80").all(conv.id)
    .map(m=>({id:m.id,role:m.role,created_at:m.created_at,body:scrub(m.body).slice(0,500)}));
}
let state=null;
try{ state=conv&&conv.state_json?JSON.parse(conv.state_json):null;}catch(_){}
const safeState=state?{
  contactStatus:state.contactStatus,
  hasPhone:Boolean(state.phone),
  hasName:Boolean(state.name),
  location:state.location?('[zona:'+String(state.location).slice(0,24)+']'):'',
  primaryService:state.primaryService||state.service||'',
  problem:scrub((state.problem||'').slice(0,240)),
  activeLeadId:state.activeLeadId||'',
  appointmentId:state.appointmentId||'',
  preferredDate:state.preferredDate||'',
  preferredTime:state.preferredTime||'',
  offeredSlotCount:(state.offeredSlots||[]).length,
  pendingConfirmation:(state.facts&&state.facts.pendingConfirmation)||'',
  contactDeferred:(state.facts&&state.facts.contactDeferred)||'',
  factsKeys:Object.keys(state.facts||{}),
}:null;
let appts=[];
try{
  appts=db.prepare("SELECT appointment_id, lead_id, date, start_time, status, created_at FROM revenue_appointments WHERE lead_id=? ORDER BY rowid DESC LIMIT 10").all(lead);
}catch(e){ appts=[{error:e.message}]; }
let outbox=[];
for(const t of ['automation_outbox','control_push_outbox']){
  try{
    const rows=db.prepare('SELECT event_type, status, correlation_id, created_at, delivered_at FROM '+t+' WHERE correlation_id=? OR payload_json LIKE ? ORDER BY rowid DESC LIMIT 12').all(lead,'%'+lead+'%');
    outbox.push({table:t,rows});
  }catch(e){ outbox.push({table:t,error:e.message}); }
}
console.log(JSON.stringify({found:true,sr:safeSr,conversation:conv&&{id:conv.id,created_at:conv.created_at,updated_at:conv.updated_at,engine:conv.engine||null,summary:scrub(conv.summary||'')},state:safeState,messages,appts,outbox},null,2));
"""

out = subprocess.check_output(
    ["docker", "exec", "-w", "/app", "homestead_web", "node", "-e", SCRIPT, LEAD],
    text=True,
    stderr=subprocess.STDOUT,
)
print(out)
