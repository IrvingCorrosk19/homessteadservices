#!/bin/sh
set -eu
APP=/opt/apps/homestead
WF_SRC="$APP/n8n/homestead-n8n-concierge-turn.prod.json"
CRED_NAME="Homestead Concierge Internal"
PROJECT_ID="mK7TAeqEmllx87Gd"
REAL_CRED_ID=$(docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT id FROM credentials_entity WHERE name='$CRED_NAME' AND type='httpHeaderAuth' LIMIT 1;")
echo "CRED=$REAL_CRED_ID"
test -n "$REAL_CRED_ID"
test -f "$WF_SRC"

python3 - <<PY
import json
from pathlib import Path
wf=json.loads(Path("$WF_SRC").read_text(encoding="utf-8"))
items=wf if isinstance(wf,list) else [wf]
for w in items:
  w["active"]=False
  w.pop("id",None); w.pop("versionId",None)
  for node in w.get("nodes") or []:
    creds=node.get("credentials") or {}
    if "httpHeaderAuth" in creds:
      creds["httpHeaderAuth"]={"id":"$REAL_CRED_ID","name":"$CRED_NAME"}
      node["credentials"]=creds
  sw=next((n for n in w.get("nodes") or [] if n.get("name")=="Switch nextAction"), None)
  print("SWITCH_VER", sw and sw.get("typeVersion"), "outputs", (sw or {}).get("parameters",{}).get("numberOutputs"))
out=items if isinstance(wf,list) else items[0]
Path("/tmp/hs-wf-fix.json").write_text(json.dumps(out), encoding="utf-8")
print("READY")
PY

OLD=$(docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "SELECT id FROM workflow_entity WHERE name ILIKE '%Concierge Turn%';" || true)
for oid in $OLD; do
  [ -z "$oid" ] && continue
  echo "DEL=$oid"
  docker exec n8n_postgres psql -U n8nuser -d n8n -c "
    DELETE FROM webhook_entity WHERE \"workflowId\"='$oid';
    DELETE FROM shared_workflow WHERE \"workflowId\"='$oid';
    DELETE FROM workflow_entity WHERE id='$oid';
  " || true
done

docker cp /tmp/hs-wf-fix.json n8n_n8n:/tmp/hs-wf-fix.json
docker exec -u node n8n_n8n n8n import:workflow --input=/tmp/hs-wf-fix.json --projectId="$PROJECT_ID"
WF_ID=$(docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT id FROM workflow_entity WHERE name ILIKE '%Concierge Turn%' ORDER BY \"updatedAt\" DESC NULLS LAST LIMIT 1;")
echo "WF_ID=$WF_ID"
test -n "$WF_ID"
docker exec n8n_postgres psql -U n8nuser -d n8n -c "
INSERT INTO shared_workflow (\"workflowId\",\"projectId\",role)
SELECT '$WF_ID','$PROJECT_ID','workflow:owner'
WHERE NOT EXISTS (SELECT 1 FROM shared_workflow WHERE \"workflowId\"='$WF_ID');
" 2>/dev/null || true
docker exec -u node n8n_n8n n8n publish:workflow --id="$WF_ID" 2>/dev/null || true
docker exec n8n_postgres psql -U n8nuser -d n8n -c "UPDATE workflow_entity SET active=true WHERE id='$WF_ID';"
docker restart n8n_n8n
i=0
while [ "$i" -lt 40 ]; do
  i=$((i+1))
  st=$(docker inspect -f '{{.State.Health.Status}}' n8n_n8n 2>/dev/null || echo starting)
  echo "t=$i $st"
  [ "$st" = "healthy" ] && break
  sleep 3
done

echo "=== chat e2e ==="
set +e
curl -sS -m 55 -o /tmp/hs-chat.json -w "CHAT_HTTP:%{http_code}\n" \
  -H "Content-Type: application/json" \
  -d '{"message":"Hola, que servicios ofrecen en Panama?"}' \
  http://127.0.0.1:3091/api/concierge/chat
set -e
python3 - <<'PY'
import json
from pathlib import Path
p=Path('/tmp/hs-chat.json')
if not p.exists():
  print('NO_BODY'); raise SystemExit(1)
raw=p.read_text(encoding='utf-8', errors='replace')
print('BODY_LEN', len(raw))
d=json.loads(raw)
for k in ('ok','engine','status','turnId','conversationId','error','processing'):
  if k in d: print(f'{k}={d[k]}')
reply=d.get('reply') or d.get('message') or ''
print('reply=', (reply[:220]+'…') if len(reply)>220 else reply)
PY

echo "=== latest exec ==="
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT e.id||'|status='||e.status||'|at='||COALESCE(e.\"startedAt\"::text,'')
FROM execution_entity e JOIN workflow_entity w ON w.id=e.\"workflowId\"
WHERE w.name ILIKE '%Concierge Turn%'
ORDER BY e.\"startedAt\" DESC NULLS LAST LIMIT 3;
"
docker logs homestead_web --since 2m 2>&1 | grep -Ei 'CONCIERGE_|TIMED|FAILED' | tail -20