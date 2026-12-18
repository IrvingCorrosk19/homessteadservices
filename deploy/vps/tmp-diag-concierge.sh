#!/bin/sh
set -eu
echo "=== homestead_web logs (concierge) ==="
docker logs homestead_web --since 5m 2>&1 | grep -Ei 'concierge|n8n|turn|error|timeout|ECONN|internal' | tail -60
echo "=== n8n logs ==="
docker logs n8n_n8n --since 5m 2>&1 | grep -Ei 'concierge|error|P0Qv|webhook|header' | tail -40
echo "=== recent executions ==="
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT e.id || '|status=' || e.status || '|at=' || COALESCE(e.\"startedAt\"::text,'') || '|finished=' || COALESCE(e.\"stoppedAt\"::text,'')
FROM execution_entity e
JOIN workflow_entity w ON w.id=e.\"workflowId\"
WHERE w.name ILIKE '%Concierge%'
ORDER BY e.\"startedAt\" DESC NULLS LAST LIMIT 8;
"
echo "=== direct authorized webhook with longer timeout ==="
set +e
docker exec homestead_web sh -c '
SECRET=$(printenv CONCIERGE_INTERNAL_SECRET)
wget -S -O /tmp/auth.out --timeout=45 \
  --header="Content-Type: application/json" \
  --header="x-homestead-internal-secret: $SECRET" \
  --post-data='"'"'{"turnId":"diag-1","conversationId":"diag-1","text":"hola"}'"'"' \
  http://n8n:5678/webhook/homestead-concierge-turn 2>&1 | awk "/HTTP\//{print}"
echo BODY_HEAD=
head -c 400 /tmp/auth.out 2>/dev/null
echo
'
set -e
echo "=== internal interpret without secret ==="
docker exec n8n_n8n wget -S -O /dev/null --timeout=5 \
  --header='Content-Type: application/json' \
  --post-data='{"conversationId":"x","turnId":"x"}' \
  http://homestead_web:3000/api/internal/concierge/interpret 2>&1 | awk '/HTTP\//{print}' || true
echo "=== internal interpret with secret ==="
docker exec homestead_web sh -c '
SECRET=$(printenv CONCIERGE_INTERNAL_SECRET)
wget -S -O /tmp/interp.out --timeout=15 \
  --header="Content-Type: application/json" \
  --header="x-homestead-internal-secret: $SECRET" \
  --post-data='"'"'{"conversationId":"diag-conv","turnId":"diag-turn","text":"hola"}'"'"' \
  http://127.0.0.1:3000/api/internal/concierge/interpret 2>&1 | awk "/HTTP\//{print}"
head -c 300 /tmp/interp.out; echo
'