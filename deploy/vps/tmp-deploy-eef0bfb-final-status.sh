#!/bin/sh
set -eu
docker cp /tmp/tmp-suppress-smoke-outbox.js homestead_web:/app/x.js
docker exec -w /app homestead_web node /app/x.js || true
docker exec homestead_web rm -f /app/x.js

echo "=== DEPLOYED ==="
echo "SHA=$(cat /opt/apps/homestead/DEPLOYED_SHA)"
docker inspect homestead_web --format 'Image={{.Image}} Health={{.State.Health.Status}} Status={{.State.Status}}'
docker exec homestead_web sh -c 'echo AGENT_VERSION=${AI_CONCIERGE_AGENT_VERSION:-MISSING}; echo V4_URL_SET=$( [ -n "$N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL" ] && echo yes || echo no ); echo ENGINE=$AI_CONCIERGE_ENGINE; echo MODE=$AI_CONCIERGE_N8N_MODE; echo TIMEOUT=$AI_CONCIERGE_TURN_TIMEOUT_MS; test -f /app/src/lib/concierge/agent-turn.ts && echo AGENT_TURN=yes'

PASS=$(docker exec n8n_n8n printenv DB_POSTGRESDB_PASSWORD)
USER=$(docker exec n8n_n8n printenv DB_POSTGRESDB_USER)
DB=$(docker exec n8n_n8n printenv DB_POSTGRESDB_DATABASE)
echo "=== WORKFLOWS ==="
docker exec -e PGPASSWORD="$PASS" n8n_postgres psql -U "$USER" -d "$DB" -At -c \
  "SELECT id||'|'||name||'|active='||active::text FROM workflow_entity WHERE id IN ('hxLOegc5SSxH4cay','CAxj8CqpOL01WC9L');"
echo "=== WEBHOOKS ==="
docker exec -e PGPASSWORD="$PASS" n8n_postgres psql -U "$USER" -d "$DB" -At -c \
  "SELECT \"webhookPath\"||'|wf='||\"workflowId\" FROM webhook_entity WHERE \"webhookPath\" LIKE '%homestead-concierge%' ORDER BY 1;"
echo "=== BACKUP ==="
cat /opt/backups/concierge-n8n-pre-LATEST.path
python3 - <<'PY'
import json
p=open("/opt/backups/concierge-n8n-pre-LATEST.path").read().strip()
m=json.load(open(p+"/manifest.json"))
print("BACKUP_INTEGRITY", m.get("integrity"), m.get("sqlite_sha256","")[:16], m.get("counts"))
PY
echo "=== PINS ==="
docker exec -w /app homestead_web node -e 'const Database=require("better-sqlite3"); const db=new Database("/app/data/homestead.sqlite",{readonly:true}); console.log(JSON.stringify(db.prepare("SELECT COALESCE(NULLIF(engine,\"\"),\"(empty)\") e, COALESCE(NULLIF(agent_version,\"\"),\"(empty)\") a, COUNT(*) c FROM concierge_conversations GROUP BY 1,2").all()));'
