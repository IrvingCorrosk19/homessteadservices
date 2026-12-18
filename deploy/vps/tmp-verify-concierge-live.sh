#!/bin/sh
set -eu
echo "=== unauth now ==="
set +e
UNAUTH=$(docker exec homestead_web wget -S -O /tmp/unauth.out --timeout=10 \
  --header='Content-Type: application/json' \
  --post-data='{"turnId":"probe2","conversationId":"probe2"}' \
  http://n8n:5678/webhook/homestead-concierge-turn 2>&1)
set -e
echo "$UNAUTH" | awk '/HTTP\//{print}'
echo "BODY=$(head -c 200 /tmp/unauth.out 2>/dev/null || true)"

echo "=== last concierge exec status/error (no payload) ==="
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT e.id || '|status=' || e.status || '|mode=' || COALESCE(e.mode,'') || '|at=' || COALESCE(e.\"startedAt\"::text,'')
FROM execution_entity e
JOIN workflow_entity w ON w.id = e.\"workflowId\"
WHERE w.name ILIKE '%Concierge Turn%'
ORDER BY e.\"startedAt\" DESC NULLS LAST
LIMIT 5;
"

echo "=== engine + internal route smoke via app ==="
# Create a turn through public chat API if possible
CODE=$(curl -sS -m 30 -o /tmp/hs-chat.json -w '%{http_code}' \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json' \
  -d '{"message":"Hola, solo una prueba de sistema. Que servicios ofrecen?","locale":"es"}' \
  http://127.0.0.1:3091/api/concierge/chat || echo 000)
echo "CHAT_HTTP=$CODE"
python3 - <<'PY'
import json
from pathlib import Path
p=Path('/tmp/hs-chat.json')
if not p.exists():
  print('NO_BODY'); raise SystemExit
raw=p.read_text(encoding='utf-8', errors='replace')
print('BODY_LEN', len(raw))
try:
  d=json.loads(raw)
except Exception as e:
  print('JSON_FAIL', e, raw[:300]); raise SystemExit
# redact
keys=sorted(d.keys()) if isinstance(d, dict) else []
print('KEYS', keys)
for k in ('ok','engine','conversationId','turnId','error','status','reply','message'):
  if isinstance(d, dict) and k in d:
    v=d[k]
    if isinstance(v, str) and len(v)>160: v=v[:160]+'…'
    print(f'{k}={v}')
PY

echo "=== wait turn if async ==="
TURN=$(python3 - <<'PY'
import json
from pathlib import Path
d=json.loads(Path('/tmp/hs-chat.json').read_text(encoding='utf-8'))
print(d.get('turnId') or d.get('turn_id') or '')
PY
)
if [ -n "$TURN" ]; then
  i=0
  while [ "$i" -lt 20 ]; do
    i=$((i+1))
    curl -sS -m 15 -o /tmp/hs-turn.json "http://127.0.0.1:3091/api/concierge/turn/$TURN" || true
    python3 - <<'PY'
import json
from pathlib import Path
d=json.loads(Path('/tmp/hs-turn.json').read_text(encoding='utf-8'))
st=d.get('status') or d.get('state') or d.get('turnStatus') or ''
print('TURN_POLL', st, 'ok=', d.get('ok'), 'engine=', d.get('engine'))
if st in ('DONE','COMPLETED','FAILED','TIMED_OUT','ERROR') or d.get('reply') or d.get('message'):
  open('/tmp/hs-turn-done','w').write('1')
PY
    [ -f /tmp/hs-turn-done ] && break
    sleep 2
  done
  rm -f /tmp/hs-turn-done
fi

echo "=== db engine pins ==="
docker exec homestead_web node -e '
const Database=require("better-sqlite3");
const db=new Database("/app/data/homestead.sqlite");
const cols=db.prepare("PRAGMA table_info(concierge_conversations)").all().map(c=>c.name);
console.log("has_engine_col="+cols.includes("engine"));
if (cols.includes("engine")) {
  console.log(JSON.stringify(db.prepare("SELECT COALESCE(NULLIF(TRIM(engine),\"\"),\"(empty)\") AS e, COUNT(*) AS n FROM concierge_conversations GROUP BY 1").all()));
}
db.close();
'