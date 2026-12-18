#!/bin/sh
set -eu
WF_ID=$(docker exec n8n_postgres psql -U n8nuser -d n8n -At -c \
  "SELECT id FROM workflow_entity WHERE name ILIKE '%Concierge Turn%' ORDER BY \"updatedAt\" DESC NULLS LAST LIMIT 1;")
echo "WF_ID=$WF_ID"
test -n "$WF_ID"

docker exec -u node n8n_n8n n8n unpublish:workflow --id="$WF_ID" 2>/dev/null || \
  docker exec -u node n8n_n8n n8n update:workflow --id="$WF_ID" --active=false || true
docker exec n8n_postgres psql -U n8nuser -d n8n -c "UPDATE workflow_entity SET active=false WHERE id='$WF_ID';"
docker restart n8n_n8n
i=0
while [ "$i" -lt 40 ]; do
  i=$((i + 1))
  st=$(docker inspect -f '{{.State.Health.Status}}' n8n_n8n 2>/dev/null || echo starting)
  echo "down_t=$i $st"
  [ "$st" = "healthy" ] && break
  sleep 3
done

docker exec -u node n8n_n8n n8n publish:workflow --id="$WF_ID" || true
docker exec n8n_postgres psql -U n8nuser -d n8n -c "UPDATE workflow_entity SET active=true WHERE id='$WF_ID';"
docker restart n8n_n8n
i=0
while [ "$i" -lt 40 ]; do
  i=$((i + 1))
  st=$(docker inspect -f '{{.State.Health.Status}}' n8n_n8n 2>/dev/null || echo starting)
  echo "up_t=$i $st"
  [ "$st" = "healthy" ] && break
  sleep 3
done

echo "ACTIVE=$(docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "SELECT id||'|'||active FROM workflow_entity WHERE id='$WF_ID';")"
echo "HOOKS=$(docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "SELECT COALESCE(\"webhookPath\",'(none)') || '|' || COALESCE(method,'?') || '|wf=' || \"workflowId\" FROM webhook_entity WHERE \"webhookPath\" ILIKE '%concierge%' OR \"webhookId\" ILIKE '%concierge%';")"
set +e
UNAUTH=$(docker exec homestead_web wget -S -O /dev/null --timeout=10 \
  --header='Content-Type: application/json' \
  --post-data='{}' \
  http://n8n:5678/webhook/homestead-concierge-turn 2>&1 | awk '/HTTP\//{print $2; exit}')
echo "UNAUTH_HTTP=${UNAUTH:-none}"
