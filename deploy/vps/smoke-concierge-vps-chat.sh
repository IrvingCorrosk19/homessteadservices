#!/bin/sh
set -eu
echo "ENGINE=$(docker exec homestead_web printenv AI_CONCIERGE_ENGINE)"
echo "MODE=$(docker exec homestead_web printenv AI_CONCIERGE_N8N_MODE)"
echo "DRY=$(docker exec homestead_web printenv AI_CONCIERGE_DRY_RUN)"
echo "WF=$(docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "SELECT id || '|' || active FROM workflow_entity WHERE name ILIKE '%Concierge Turn%' ORDER BY \"updatedAt\" DESC LIMIT 1;")"
echo "HOOK=$(docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "SELECT \"webhookPath\" || '|' || method FROM webhook_entity WHERE \"webhookPath\" ILIKE '%concierge%';")"

COOKIE_JAR=/tmp/hs-smoke-cookies.txt
rm -f "$COOKIE_JAR"
BASE=http://127.0.0.1:3091

say() {
  msg=$1
  resp=$(curl -sS -m 60 -c "$COOKIE_JAR" -b "$COOKIE_JAR" \
    -H 'content-type: application/json' \
    -H "origin: $BASE" \
    -X POST "$BASE/api/concierge/chat" \
    --data-binary "{\"message\":$(python3 -c "import json,sys; print(json.dumps(sys.argv[1]))" "$msg")}")
  echo "U: $msg"
  echo "$resp" | python3 -c 'import sys,json; d=json.load(sys.stdin); print("A:", (d.get("reply") or "")[:240]); print("meta:", d.get("status"), d.get("engine"), d.get("leadId"), d.get("turnId","")[:8], d.get("n8nExecutionId","")[:8] if d.get("n8nExecutionId") else "")'
  echo "---"
}

say "Hola"
say "Tengo una fuga de agua en el baño debajo del lavamanos"
say "Antes del teléfono: es un apartamento y empezó ayer en la noche"
say "Me llamo Nora VpsPrueba, teléfono 65557701, estoy en Betania"
say "registra la solicitud por favor"

echo "SMOKE_DONE"
