#!/bin/sh
set -eu
echo "=== WEB ENV (no secrets) ==="
docker exec homestead_web printenv AI_CONCIERGE_ENGINE AI_CONCIERGE_N8N_MODE AI_CONCIERGE_DRY_RUN AI_CONCIERGE_ENABLED AI_CONCIERGE_CREATE_LEADS AI_CONCIERGE_TURN_TIMEOUT_MS OPENAI_TEXT_MODEL OPENAI_CONCIERGE_MODEL NODE_ENV HOMESTEAD_CONTROL_ISOLATED 2>/dev/null || true
docker exec homestead_web sh -c 'test -n "$N8N_CONCIERGE_TURN_WEBHOOK_URL" && echo WEBHOOK=SET || echo WEBHOOK=MISSING'
docker exec homestead_web sh -c 'test -n "$CONCIERGE_INTERNAL_SECRET" && echo SECRET=SET || echo SECRET=MISSING'
docker exec homestead_web sh -c 'test -n "$OPENAI_API_KEY" && echo OPENAI_KEY=SET || echo OPENAI_KEY=MISSING'
echo "=== IMAGE ==="
docker inspect homestead_web --format 'created={{.Created}} image={{.Config.Image}}'
echo "=== N8N VERSION ==="
docker exec n8n_n8n n8n --version 2>/dev/null || echo n8n_version_unknown
echo "=== WORKFLOWS ==="
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "SELECT id || '|' || name || '|active=' || active || '|updated=' || \"updatedAt\" FROM workflow_entity WHERE name ILIKE '%Concierge%' ORDER BY \"updatedAt\" DESC LIMIT 8;"
echo "=== HOOKS ==="
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "SELECT \"webhookPath\" || '|' || method || '|wf=' || \"workflowId\" FROM webhook_entity WHERE \"webhookPath\" ILIKE '%concierge%';"
echo "=== CONTAINERS ==="
docker ps --format '{{.Names}} {{.Image}} {{.Status}}' | grep -E 'homestead|n8n' || true
