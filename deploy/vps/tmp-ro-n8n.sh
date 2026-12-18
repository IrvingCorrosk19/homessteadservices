#!/bin/sh
set -eu
OUT=/tmp/cand-eef0bfb-ro-prod
mkdir -p "$OUT"
docker cp /tmp/tmp-ro-query.js homestead_web:/app/tmp-ro-query.js
docker exec -w /app homestead_web node /app/tmp-ro-query.js | tee "$OUT/sqlite-ro2.txt"
docker exec homestead_web rm -f /app/tmp-ro-query.js || true

USER=$(docker exec n8n_n8n printenv DB_POSTGRESDB_USER 2>/dev/null || true)
DB=$(docker exec n8n_n8n printenv DB_POSTGRESDB_DATABASE 2>/dev/null || true)
HOST=$(docker exec n8n_n8n printenv DB_POSTGRESDB_HOST 2>/dev/null || echo n8n_postgres)
echo "n8n_db_user=${USER:-unknown}" | tee "$OUT/n8n-meta.txt"
echo "n8n_db_name=${DB:-unknown}" | tee -a "$OUT/n8n-meta.txt"
echo "n8n_db_host=${HOST}" | tee -a "$OUT/n8n-meta.txt"

# Query from n8n app container (has network + env), avoid printing password
if [ -n "${USER}" ] && [ -n "${DB}" ]; then
  docker exec n8n_n8n sh -c 'command -v psql >/dev/null && psql -h "$DB_POSTGRESDB_HOST" -U "$DB_POSTGRESDB_USER" -d "$DB_POSTGRESDB_DATABASE" -t -A -c "SELECT id||'"'"'|'"'"'||name||'"'"'|active='"'"'||(active::text) FROM workflow_entity WHERE lower(name) LIKE '"'"'%homestead%'"'"' AND (lower(name) LIKE '"'"'%concierge%'"'"' OR lower(name) LIKE '"'"'%agent%'"'"') ORDER BY name;"' \
    2>&1 | tee "$OUT/n8n-workflows.txt" || echo "wf_query_failed" | tee "$OUT/n8n-workflows.txt"
  docker exec n8n_n8n sh -c 'command -v psql >/dev/null && PGPASSWORD="$DB_POSTGRESDB_PASSWORD" psql -h "$DB_POSTGRESDB_HOST" -U "$DB_POSTGRESDB_USER" -d "$DB_POSTGRESDB_DATABASE" -t -A -c "SELECT webhookpath||'"'"'|method='"'"'||method||'"'"'|workflowId='"'"'||\"workflowId\" FROM webhook_entity WHERE webhookpath LIKE '"'"'%homestead-concierge%'"'"' ORDER BY webhookpath;"' \
    2>&1 | tee "$OUT/n8n-webhooks.txt" || echo "webhook_query_failed" | tee "$OUT/n8n-webhooks.txt"
fi

# Fallback: reuse known active prod marker via n8n REST is not available without auth.
echo OUT=$OUT
