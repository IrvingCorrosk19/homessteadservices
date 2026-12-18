#!/bin/sh
set -eu
PASS=$(docker exec n8n_n8n printenv DB_POSTGRESDB_PASSWORD)
USER=$(docker exec n8n_n8n printenv DB_POSTGRESDB_USER)
DB=$(docker exec n8n_n8n printenv DB_POSTGRESDB_DATABASE)
psql() { docker exec -e PGPASSWORD="$PASS" n8n_postgres psql -U "$USER" -d "$DB" "$@"; }

echo "=== WF ==="
psql -At -c "SELECT id||'|active='||active::text||'|'||name FROM workflow_entity WHERE id IN ('hxLOegc5SSxH4cay','CAxj8CqpOL01WC9L');"
echo "=== WEBHOOKS ==="
psql -At -c "SELECT \"webhookPath\" || '|' || method || '|wf=' || \"workflowId\" FROM webhook_entity ORDER BY 1;"

# Force republish + active
psql -c "UPDATE workflow_entity SET active=false WHERE id='hxLOegc5SSxH4cay';" >/dev/null
docker exec -u node n8n_n8n n8n publish:workflow --id=hxLOegc5SSxH4cay 2>&1 | tail -5 || true
psql -c "UPDATE workflow_entity SET active=true WHERE id='hxLOegc5SSxH4cay';" >/dev/null
# Keep v2 active
psql -c "UPDATE workflow_entity SET active=true WHERE id='CAxj8CqpOL01WC9L';" >/dev/null

docker restart n8n_n8n
i=0
while [ "$i" -lt 40 ]; do
  i=$((i + 1))
  st=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' n8n_n8n)
  echo "t=$i $st"
  [ "$st" = "healthy" ] && break
  sleep 2
done
sleep 2
echo "=== WEBHOOKS AFTER ==="
psql -At -c "SELECT \"webhookPath\" || '|' || method || '|wf=' || \"workflowId\" FROM webhook_entity WHERE \"webhookPath\" LIKE '%homestead%' ORDER BY 1;"
psql -At -c "SELECT id||'|active='||active::text FROM workflow_entity WHERE id IN ('hxLOegc5SSxH4cay','CAxj8CqpOL01WC9L');"

set +e
SECRET=$(docker exec homestead_web printenv CONCIERGE_INTERNAL_SECRET)
for path in webhook/homestead-concierge-turn-v4 webhook-test/homestead-concierge-turn-v4; do
  code=$(docker exec homestead_web wget -S -O /dev/null --timeout=8 \
    --header='Content-Type: application/json' --post-data='{}' \
    "http://n8n:5678/${path}" 2>&1 | awk '/HTTP\//{print $2; exit}')
  echo "UNAUTH_$path=${code:-none}"
  code2=$(docker exec homestead_web wget -S -O /tmp/v4b.txt --timeout=15 \
    --header='Content-Type: application/json' \
    --header="x-homestead-internal-secret: $SECRET" \
    --post-data='{"turnId":"t1","conversationId":"00000000-0000-0000-0000-0000000000aa"}' \
    "http://n8n:5678/${path}" 2>&1 | awk '/HTTP\//{print $2; exit}')
  echo "AUTH_$path=${code2:-none}"
done
