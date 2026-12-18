#!/bin/sh
set -eu
COOKIE_JAR=/tmp/hs-journey-cookies.txt
rm -f "$COOKIE_JAR"
BASE=http://127.0.0.1:3091

say() {
  msg=$1
  resp=$(curl -sS -m 60 -c "$COOKIE_JAR" -b "$COOKIE_JAR" \
    -H 'content-type: application/json' \
    -H "origin: $BASE" \
    -X POST "$BASE/api/concierge/chat" \
    --data-binary "{\"message\":$(python3 -c "import json,sys; print(json.dumps(sys.argv[1]))" "$msg")}")
  echo "U: $msg"
  echo "$resp" | python3 -c 'import sys,json; d=json.load(sys.stdin); print("A:", (d.get("reply") or "")[:260]); print("meta:", d.get("status"), d.get("leadId"), (d.get("turnId") or "")[:8], d.get("n8nExecutionId"))'
  echo "---"
  echo "$resp" > /tmp/hs-journey-last.json
}

echo "=== JOURNEY create+book+reschedule+cancel ==="
say "Hola"
say "Tengo una fuga debajo del lavamanos en el baño"
say "Soy Journey Vps, teléfono 65556601, estoy en El Cangrejo"
say "sí, créala"
say "quiero agendar una visita"
# pick first offered slot if chips present
python3 - <<'PY'
import json
d=json.load(open('/tmp/hs-journey-last.json'))
chips=d.get('chips') or []
print('CHIPS', chips[:6])
slots=d.get('slotGroups') or []
print('SLOT_GROUPS', json.dumps(slots, ensure_ascii=False)[:500])
PY

say "mañana en la mañana"
say "el primero"
say "mejor reprograma la cita"
say "el segundo"
say "cancela la cita por favor"
say "sí, confirma"

LEAD=$(python3 -c 'import json; print(json.load(open("/tmp/hs-journey-last.json")).get("leadId") or "")')
echo "LEAD=$LEAD"

docker exec homestead_web node <<NODE
const Database=require('better-sqlite3');
const db=new Database('/app/data/homestead.sqlite',{readonly:true});
const lead=process.env.LEAD||'$LEAD';
if(!lead){ console.log('NO_LEAD'); process.exit(0); }
const sr=db.prepare('SELECT public_id, status, phone, service, location, summary FROM service_requests WHERE public_id=?').get(lead);
console.log('SR', JSON.stringify(sr));
const ap=db.prepare('SELECT id, status, starts_at, ends_at FROM appointments WHERE service_request_id=? OR request_public_id=? ORDER BY created_at DESC LIMIT 3').all(lead, lead);
console.log('APPTS', JSON.stringify(ap));
try {
  const out=db.prepare("SELECT id, kind, status, substr(payload_json,1,180) p FROM control_push_outbox WHERE payload_json LIKE ? OR request_public_id=? ORDER BY id DESC LIMIT 5").all('%'+lead+'%', lead);
  console.log('PUSH_OUTBOX', JSON.stringify(out));
} catch(e) { console.log('PUSH_OUTBOX_ERR', e.message); }
try {
  const ao=db.prepare("SELECT id, kind, status, substr(payload_json,1,180) p FROM automation_outbox WHERE payload_json LIKE ? ORDER BY id DESC LIMIT 5").all('%'+lead+'%');
  console.log('AUTO_OUTBOX', JSON.stringify(ao));
} catch(e) { console.log('AUTO_OUTBOX_ERR', e.message); }
NODE

echo "JOURNEY_DONE"
