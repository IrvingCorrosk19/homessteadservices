#!/bin/sh
set -eu
OUT=/tmp/cand-eef0bfb-ro-prod
PASS=$(docker exec n8n_n8n printenv DB_POSTGRESDB_PASSWORD)
USER=$(docker exec n8n_n8n printenv DB_POSTGRESDB_USER)
DB=$(docker exec n8n_n8n printenv DB_POSTGRESDB_DATABASE)
docker exec -e PGPASSWORD="$PASS" n8n_postgres \
  psql -U "$USER" -d "$DB" -t -A -c \
  'SELECT "webhookPath" || '"'"'|'"'"' || method || '"'"'|'"'"' || "workflowId" FROM webhook_entity WHERE "webhookPath" LIKE '"'"'%homestead%'"'"' ORDER BY 1;' \
  | tee "$OUT/n8n-webhooks.txt"
