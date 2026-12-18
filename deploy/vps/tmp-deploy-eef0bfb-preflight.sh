#!/bin/sh
set -eu
echo "=== PREFLIGHT ==="
echo "PROD_SHA=$(cat /opt/apps/homestead/DEPLOYED_SHA 2>/dev/null || echo missing)"
docker inspect homestead_web --format 'Image={{.Image}} Status={{.State.Status}}'
docker image inspect sha256:535037c763c6372b9b120bb4a7c26734d681a550532ed22cff677082f8b231e7 --format 'CAND={{.Id}}'
docker images --format '{{.Repository}}:{{.Tag}} {{.ID}}' | grep candidate-eef0bfb | head -5
PASS=$(docker exec n8n_n8n printenv DB_POSTGRESDB_PASSWORD)
USER=$(docker exec n8n_n8n printenv DB_POSTGRESDB_USER)
DB=$(docker exec n8n_n8n printenv DB_POSTGRESDB_DATABASE)
docker exec -e PGPASSWORD="$PASS" n8n_postgres \
  psql -U "$USER" -d "$DB" -t -A -c \
  "SELECT id||'|'||name||'|active='||(active::text) FROM workflow_entity WHERE lower(name) LIKE '%homestead%' ORDER BY name;"
echo "WF_V4_FILE=$(test -f /opt/apps/homestead-candidate-eef0bfb/n8n/homestead-n8n-concierge-agent-turn.json && echo yes || echo no)"
grep -E 'AI_CONCIERGE_AGENT_VERSION|N8N_CONCIERGE_AGENT_V4|AI_CONCIERGE_ENGINE|AI_CONCIERGE_TURN_TIMEOUT|N8N_CONCIERGE_TURN_WEBHOOK' /opt/apps/homestead/deploy/vps/docker-compose.yml || true
echo "ENV_KEYS_PRESENT:"
awk -F= '/^(AI_CONCIERGE_|N8N_CONCIERGE_)/{print $1}' /opt/apps/homestead/deploy/vps/.env | sort
