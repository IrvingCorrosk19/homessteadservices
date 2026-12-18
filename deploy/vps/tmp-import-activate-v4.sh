#!/bin/sh
# Import + activate ONLY Agent Turn v4. Does NOT deactivate/delete v2 Concierge Turn.
set -eu
CRED_NAME="Homestead Concierge Internal"
PROJECT_ID="mK7TAeqEmllx87Gd"
WF_SRC=/opt/apps/homestead-candidate-eef0bfb/n8n/homestead-n8n-concierge-agent-turn.json
test -f "$WF_SRC"

PASS=$(docker exec n8n_n8n printenv DB_POSTGRESDB_PASSWORD)
USER=$(docker exec n8n_n8n printenv DB_POSTGRESDB_USER)
DB=$(docker exec n8n_n8n printenv DB_POSTGRESDB_DATABASE)
psql() { docker exec -e PGPASSWORD="$PASS" n8n_postgres psql -U "$USER" -d "$DB" "$@"; }

REAL_CRED_ID=$(psql -At -c "
SELECT id FROM credentials_entity
WHERE name='$CRED_NAME' AND type='httpHeaderAuth'
ORDER BY \"updatedAt\" DESC NULLS LAST LIMIT 1;
")
echo "REAL_CRED_ID_SET=$( [ -n "$REAL_CRED_ID" ] && echo yes || echo no )"
test -n "$REAL_CRED_ID"

psql -v ON_ERROR_STOP=1 -c "
INSERT INTO shared_credentials (\"credentialsId\", \"projectId\", role)
SELECT '$REAL_CRED_ID', '$PROJECT_ID', 'credential:owner'
WHERE NOT EXISTS (
  SELECT 1 FROM shared_credentials
  WHERE \"credentialsId\"='$REAL_CRED_ID' AND \"projectId\"='$PROJECT_ID'
);
" >/dev/null

# Remove prior Agent Turn v4 only (by name / webhook path), never Concierge Turn v2
OLD=$(psql -At -c "
SELECT id FROM workflow_entity
WHERE name ILIKE '%Concierge Agent Turn%' OR name ILIKE '%agent turn (v4)%';
" || true)
for oid in $OLD; do
  [ -z "$oid" ] && continue
  echo "REPLACE_OLD_V4=$oid"
  docker exec -u node n8n_n8n n8n export:workflow --id="$oid" --output="/tmp/wf-v4-backup-$oid.json" 2>/dev/null || true
  psql -c "UPDATE workflow_entity SET active=false WHERE id='$oid';" >/dev/null || true
  psql -c "DELETE FROM webhook_entity WHERE \"workflowId\"='$oid'; DELETE FROM shared_workflow WHERE \"workflowId\"='$oid'; DELETE FROM workflow_entity WHERE id='$oid';" >/dev/null || true
done

python3 - <<PY
import json
from pathlib import Path
wf = json.loads(Path("$WF_SRC").read_text(encoding="utf-8"))
items = wf if isinstance(wf, list) else [wf]
cred_id = "$REAL_CRED_ID"
for w in items:
    w["active"] = False
    w["name"] = "HOMESTEAD — Concierge Agent Turn (v4)"
    w.pop("id", None)
    w.pop("versionId", None)
    for node in w.get("nodes") or []:
        creds = node.get("credentials") or {}
        if "httpHeaderAuth" in creds:
            creds["httpHeaderAuth"] = {"id": cred_id, "name": "$CRED_NAME"}
            node["credentials"] = creds
        # ensure webhook path
        params = node.get("parameters") or {}
        if node.get("type") == "n8n-nodes-base.webhook":
            params["path"] = "homestead-concierge-turn-v4"
            node["parameters"] = params
            node["webhookId"] = "homestead-concierge-turn-v4"
out = items if isinstance(wf, list) else items[0]
Path("/tmp/hs-agent-turn-v4-ready.json").write_text(json.dumps(out), encoding="utf-8")
print("WF_V4_READY nodes=", len((out if isinstance(out, dict) else out[0]).get("nodes") or []))
PY

docker cp /tmp/hs-agent-turn-v4-ready.json n8n_n8n:/tmp/hs-agent-turn-v4-ready.json
docker exec -u node n8n_n8n n8n import:workflow --input=/tmp/hs-agent-turn-v4-ready.json --projectId="$PROJECT_ID"
docker exec -u node n8n_n8n rm -f /tmp/hs-agent-turn-v4-ready.json 2>/dev/null || true

WF_ID=$(psql -At -c "
SELECT id FROM workflow_entity
WHERE name = 'HOMESTEAD — Concierge Agent Turn (v4)'
ORDER BY \"updatedAt\" DESC NULLS LAST LIMIT 1;
")
echo "WF_V4_ID=$WF_ID"
test -n "$WF_ID"

psql -c "
INSERT INTO shared_workflow (\"workflowId\", \"projectId\", role)
SELECT '$WF_ID', '$PROJECT_ID', 'workflow:owner'
WHERE NOT EXISTS (SELECT 1 FROM shared_workflow WHERE \"workflowId\"='$WF_ID');
" >/dev/null 2>&1 || true

docker exec -u node n8n_n8n n8n publish:workflow --id="$WF_ID" 2>/dev/null || true
psql -v ON_ERROR_STOP=1 -c "UPDATE workflow_entity SET active=true WHERE id='$WF_ID';"

# Confirm v2 still active
V2=$(psql -At -c "SELECT id||'|active='||active::text FROM workflow_entity WHERE id='CAxj8CqpOL01WC9L';")
echo "V2_STATUS=$V2"
echo "$V2" | grep -q 'active=true'

# Restart n8n so webhook registers (shared n8n — brief; required for new webhook path)
docker restart n8n_n8n
i=0
while [ "$i" -lt 45 ]; do
  i=$((i + 1))
  st=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' n8n_n8n 2>/dev/null || echo starting)
  echo "n8n_health_t=$i $st"
  [ "$st" = "healthy" ] || [ "$st" = "running" ] && [ "$i" -gt 3 ] && break
  sleep 3
done
# wait healthy preferentially
i=0
while [ "$i" -lt 30 ]; do
  i=$((i + 1))
  st=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' n8n_n8n 2>/dev/null || echo none)
  echo "n8n_health2_t=$i $st"
  [ "$st" = "healthy" ] && break
  sleep 2
done

HOOK=$(psql -At -c "
SELECT \"webhookPath\"||'|'||method||'|wf='||\"workflowId\"
FROM webhook_entity WHERE \"webhookPath\" LIKE '%homestead-concierge%' ORDER BY 1;
")
echo "HOOKS=$HOOK"

# Auth probes from homestead_web (has secret)
set +e
UNAUTH=$(docker exec homestead_web wget -S -O /dev/null --timeout=10 \
  --header='Content-Type: application/json' \
  --post-data='{"turnId":"x","conversationId":"y"}' \
  http://n8n:5678/webhook/homestead-concierge-turn-v4 2>&1 | awk '/HTTP\//{print $2; exit}')
echo "V4_UNAUTH_HTTP=${UNAUTH:-none}"

SECRET=$(docker exec homestead_web printenv CONCIERGE_INTERNAL_SECRET)
# Header name from credential — Homestead Concierge Internal typically uses X-Homestead-Internal or Authorization
# Probe common header used by v2
AUTH=$(docker exec homestead_web wget -S -O /tmp/v4-auth-body.txt --timeout=15 \
  --header='Content-Type: application/json' \
  --header="X-Homestead-Internal: $SECRET" \
  --post-data='{"turnId":"smoke-auth","conversationId":"00000000-0000-0000-0000-000000000001"}' \
  http://n8n:5678/webhook/homestead-concierge-turn-v4 2>&1 | awk '/HTTP\//{print $2; exit}')
echo "V4_AUTH_X_INTERNAL_HTTP=${AUTH:-none}"
if [ "${AUTH:-}" != "200" ] && [ "${AUTH:-}" != "201" ]; then
  AUTH2=$(docker exec homestead_web wget -S -O /tmp/v4-auth-body.txt --timeout=15 \
    --header='Content-Type: application/json' \
    --header="Authorization: Bearer $SECRET" \
    --post-data='{"turnId":"smoke-auth2","conversationId":"00000000-0000-0000-0000-000000000001"}' \
    http://n8n:5678/webhook/homestead-concierge-turn-v4 2>&1 | awk '/HTTP\//{print $2; exit}')
  echo "V4_AUTH_BEARER_HTTP=${AUTH2:-none}"
fi
# Also try header name from credential type httpHeaderAuth - inspect name without value
psql -At -c "SELECT name||'|'||type FROM credentials_entity WHERE name='$CRED_NAME';" || true
echo "V4_IMPORT_DONE"
