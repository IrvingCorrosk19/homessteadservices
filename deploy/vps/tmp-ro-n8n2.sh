#!/bin/sh
set -eu
OUT=/tmp/cand-eef0bfb-ro-prod
mkdir -p "$OUT"
# From n8n container: use its env and network alias "postgres"
docker exec n8n_n8n sh -c '
export PGPASSWORD="$DB_POSTGRESDB_PASSWORD"
if command -v psql >/dev/null 2>&1; then
  PSQL=psql
else
  echo NO_PSQL
  exit 0
fi
$PSQL -h "$DB_POSTGRESDB_HOST" -U "$DB_POSTGRESDB_USER" -d "$DB_POSTGRESDB_DATABASE" -t -A -c \
  "SELECT id||'"'"'|'"'"'||name||'"'"'|active='"'"'||(active::text) FROM workflow_entity WHERE lower(name) LIKE '"'"'%homestead%'"'"' ORDER BY name;"
' 2>&1 | tee "$OUT/n8n-workflows.txt"

docker exec n8n_n8n sh -c '
export PGPASSWORD="$DB_POSTGRESDB_PASSWORD"
psql -h "$DB_POSTGRESDB_HOST" -U "$DB_POSTGRESDB_USER" -d "$DB_POSTGRESDB_DATABASE" -t -A -c \
  "SELECT webhookpath||'"'"'|method='"'"'||method||'"'"'|workflowId='"'"'||\"workflowId\" FROM webhook_entity WHERE webhookpath LIKE '"'"'%homestead%'"'"' ORDER BY webhookpath;"
' 2>&1 | tee "$OUT/n8n-webhooks.txt" || true

# If no psql in n8n, query via postgres container with discovered user
if grep -q NO_PSQL "$OUT/n8n-workflows.txt" 2>/dev/null || [ ! -s "$OUT/n8n-workflows.txt" ]; then
  PASS=$(docker exec n8n_n8n printenv DB_POSTGRESDB_PASSWORD)
  USER=$(docker exec n8n_n8n printenv DB_POSTGRESDB_USER)
  DB=$(docker exec n8n_n8n printenv DB_POSTGRESDB_DATABASE)
  docker exec -e PGPASSWORD="$PASS" n8n_postgres \
    psql -U "$USER" -d "$DB" -t -A -c \
    "SELECT id||'|'||name||'|active='||(active::text) FROM workflow_entity WHERE lower(name) LIKE '%homestead%' ORDER BY name;" \
    | tee "$OUT/n8n-workflows.txt"
  docker exec -e PGPASSWORD="$PASS" n8n_postgres \
    psql -U "$USER" -d "$DB" -t -A -c \
    "SELECT webhookpath||'|method='||method||'|workflowId='||\"workflowId\" FROM webhook_entity WHERE webhookpath LIKE '%homestead%' ORDER BY webhookpath;" \
    | tee "$OUT/n8n-webhooks.txt"
fi
echo DONE
