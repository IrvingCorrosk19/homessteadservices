#!/bin/sh
set -eu
echo "=== exec 9727 ==="
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "SELECT id||'|status='||status FROM execution_entity WHERE id='9727';"
echo "=== chat e2e now ==="
curl -sS -m 55 -o /tmp/hs-chat.json -w "CHAT_HTTP:%{http_code}\n" \
  -H "Content-Type: application/json" \
  -d '{"message":"Hola, que servicios ofrecen en Panama?"}' \
  http://127.0.0.1:3091/api/concierge/chat
python3 - <<'PY'
import json
from pathlib import Path
d=json.loads(Path('/tmp/hs-chat.json').read_text(encoding='utf-8'))
for k in ('ok','engine','status','turnId','conversationId','error','processing','n8nExecutionId'):
  if k in d: print(f'{k}={d[k]}')
reply=str(d.get('reply') or '')
print('reply=', reply[:300])
PY
echo "=== latest concierge execs ==="
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT e.id||'|status='||e.status||'|at='||COALESCE(e.\"startedAt\"::text,'')
FROM execution_entity e JOIN workflow_entity w ON w.id=e.\"workflowId\"
WHERE w.name ILIKE '%Concierge Turn%'
ORDER BY e.\"startedAt\" DESC NULLS LAST LIMIT 5;
"
# if still failed, dump last error message snippet
LAST=$(docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT e.id FROM execution_entity e JOIN workflow_entity w ON w.id=e.\"workflowId\"
WHERE w.name ILIKE '%Concierge Turn%' ORDER BY e.\"startedAt\" DESC LIMIT 1;")
echo "LAST=$LAST"
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT left(data::text, 800) FROM execution_data WHERE \"executionId\"='$LAST' LIMIT 1;
" 2>/dev/null | tr '\n' ' ' | head -c 900; echo