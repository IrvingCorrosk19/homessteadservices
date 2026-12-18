#!/bin/sh
# Read-only production probe for candidate packaging. No mutations.
set -eu
OUT=/tmp/cand-eef0bfb-ro-prod
mkdir -p "$OUT"
{
  echo "PROBE_AT=$(TZ=America/Panama date -Iseconds)"
  echo "DEPLOYED_SHA=$(cat /opt/apps/homestead/DEPLOYED_SHA 2>/dev/null || echo missing)"
  docker inspect homestead_web --format 'Image={{.Image}} Status={{.State.Status}} Health={{if .State.Health}}{{.State.Health.Status}}{{else}}n/a{{end}} Created={{.Created}}'
  echo "=== ENV (names/presence only) ==="
  docker exec homestead_web sh -c 'for k in AI_CONCIERGE_ENABLED AI_CONCIERGE_ENGINE AI_CONCIERGE_N8N_MODE AI_CONCIERGE_AGENT_VERSION AI_CONCIERGE_DRY_RUN AI_CONCIERGE_CREATE_LEADS AI_CONCIERGE_TURN_TIMEOUT_MS N8N_CONCIERGE_TURN_WEBHOOK_URL N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL N8N_CONTROL_PUSH_WEBHOOK_URL DATA_DIR; do
    v=$(printenv "$k" 2>/dev/null || true)
    if [ -z "$v" ]; then echo "$k=MISSING"; else
      case "$k" in
        *WEBHOOK_URL*|*SECRET*|*KEY*) echo "$k=SET len=${#v}" ;;
        *) echo "$k=$v" ;;
      esac
    fi
  done
  for s in CONCIERGE_INTERNAL_SECRET OPENAI_API_KEY N8N_HOMESTEAD_WEBHOOK_SECRET; do
    v=$(printenv "$s" 2>/dev/null || true)
    if [ -z "$v" ]; then echo "$s=MISSING"; else echo "$s=SET len=${#v}"; fi
  done'
  echo "=== CODE MARKERS ==="
  docker exec homestead_web sh -c 'test -f /app/src/lib/concierge/agent-turn.ts && echo agent_turn=yes || echo agent_turn=no; test -f /app/src/lib/concierge/supervised-improvement.ts && echo supervised=yes || echo supervised=no'
  echo "=== SQLITE SCHEMA (no PII) ==="
  docker exec homestead_web sh -c 'DB=$(printenv DATA_DIR 2>/dev/null || echo /data)/homestead.sqlite; ls -la "$DB" 2>&1 | head -2; sqlite3 "$DB" "PRAGMA integrity_check;" 2>&1 | head -1
  sqlite3 "$DB" "SELECT COUNT(*) FROM concierge_conversations;" 2>&1 | sed "s/^/conv_count=/"
  sqlite3 "$DB" "PRAGMA table_info(concierge_conversations);" 2>&1 | awk -F\\| "{print \$2}" | tr "\n" " "; echo
  sqlite3 "$DB" "SELECT COALESCE(engine,\"(empty)\") e, COUNT(*) c FROM concierge_conversations GROUP BY 1;" 2>&1
  sqlite3 "$DB" "SELECT COUNT(*) FROM pragma_table_info(\"concierge_conversations\") WHERE name=\"agent_version\";" 2>&1 | sed "s/^/agent_version_col=/"
  sqlite3 "$DB" "SELECT COUNT(*) FROM service_requests;" 2>&1 | sed "s/^/sr_count=/"
  sqlite3 "$DB" "SELECT COUNT(*) FROM revenue_appointments;" 2>&1 | sed "s/^/appt_count=/"
  sqlite3 "$DB" "SELECT COUNT(*) FROM pragma_table_info(\"service_requests\") WHERE name=\"conversation_id\";" 2>&1 | sed "s/^/sr_conversation_id_col=/"'
  echo "=== N8N WORKFLOWS (concierge only) ==="
  docker exec n8n sh -c 'wget -qO- http://127.0.0.1:5678/healthz 2>/dev/null || true; echo'
} | tee "$OUT/ro-prod.txt" || true

# n8n via sqlite/postgres if available — best effort without secrets
docker exec n8n printenv DB_TYPE DB_POSTGRESDB_DATABASE 2>/dev/null | tee -a "$OUT/ro-prod.txt" || true
echo OUT=$OUT
