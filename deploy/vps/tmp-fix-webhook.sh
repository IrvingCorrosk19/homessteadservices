#!/bin/sh
set -eu
echo "=== workflow active ==="
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "SELECT id,name,active FROM workflow_entity WHERE name ILIKE '%Concierge%';"
echo "=== webhooks ==="
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "SELECT \"webhookPath\", method, \"workflowId\", \"webhookId\" FROM webhook_entity WHERE \"webhookPath\" ILIKE '%concierge%' OR \"webhookId\" ILIKE '%concierge%';"
echo "=== n8n activated log ==="
docker logs n8n_n8n --since 3m 2>&1 | grep -Ei 'Activated|Concierge|error|Error' | tail -20
echo "=== wget webhook ==="
set +e
docker exec homestead_web sh -c '
SECRET=$(printenv CONCIERGE_INTERNAL_SECRET)
echo URL=$(printenv N8N_CONCIERGE_TURN_WEBHOOK_URL)
wget -S -O /tmp/w.out --timeout=20 \
  --header="Content-Type: application/json" \
  --header="x-homestead-internal-secret: $SECRET" \
  --post-data='"'"'{"turnId":"t1","conversationId":"c1"}'"'"' \
  http://n8n:5678/webhook/homestead-concierge-turn 2>&1 | awk "/HTTP\//{print}"
echo BODY; head -c 300 /tmp/w.out; echo
wget -S -O /dev/null --timeout=10 \
  --header="Content-Type: application/json" \
  --header="x-homestead-internal-secret: $SECRET" \
  --post-data="{}" \
  http://n8n:5678/webhook-test/homestead-concierge-turn 2>&1 | awk "/HTTP\//{print}"
'
# Also try activate via n8n CLI if exists
docker exec -u node n8n_n8n n8n list:workflow 2>&1 | grep -i concierge || true