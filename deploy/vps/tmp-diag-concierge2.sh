#!/bin/sh
set -eu
echo "=== execution 9724 error snippet ==="
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT left(COALESCE(data::text,''), 2500) FROM execution_data WHERE \"executionId\"='9724' LIMIT 1;
" 2>/dev/null || docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT column_name FROM information_schema.columns WHERE table_name LIKE 'execution%' ORDER BY 1;
"
echo "=== list routes in container ==="
docker exec homestead_web sh -c 'ls -la /app/server/app/api/internal/concierge 2>/dev/null || ls -la /app/.next/server/app/api/internal/concierge 2>/dev/null || find /app -path "*internal/concierge*" -type d 2>/dev/null | head'
echo "=== interpret with proper body from n8n container ==="
docker exec homestead_web sh -c '
SECRET=$(printenv CONCIERGE_INTERNAL_SECRET)
wget -S -O /tmp/i.out --timeout=15 \
  --header="Content-Type: application/json" \
  --header="x-homestead-internal-secret: $SECRET" \
  --post-data='"'"'{"conversationId":"a2036274","text":"hola prueba"}'"'"' \
  http://127.0.0.1:3000/api/internal/concierge/interpret 2>&1 | awk "/HTTP\//{print}"
echo OUT=
cat /tmp/i.out; echo
'
echo "=== chat again short ==="
curl -sS -m 20 -o /tmp/hs-chat.json -w "CHAT:%{http_code}\n" \
  -H "Content-Type: application/json" \
  -d "{\"message\":\"Hola, que servicios ofrecen?\"}" \
  http://127.0.0.1:3091/api/concierge/chat || echo CHAT_FAIL
head -c 500 /tmp/hs-chat.json; echo
docker logs homestead_web --since 1m 2>&1 | grep -Ei "CONCIERGE_|error|Error" | tail -30