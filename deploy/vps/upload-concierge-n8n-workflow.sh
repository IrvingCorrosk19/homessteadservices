#!/bin/sh
# Upload + activate Concierge Turn workflow on shared VPS n8n.
# Expects: /opt/apps/homestead/n8n/homestead-n8n-concierge-turn.prod.json already synced.
set -eu
APP=/opt/apps/homestead
WF_SRC="$APP/n8n/homestead-n8n-concierge-turn.prod.json"
CRED_NAME="Homestead Concierge Internal"
PROJECT_ID="mK7TAeqEmllx87Gd"
STAMP=$(date -u +%Y%m%d-%H%M%S)
BACKUP_DIR="/opt/backups/concierge-n8n-wf-$STAMP"

test -f "$WF_SRC"
mkdir -p "$BACKUP_DIR"

# Backup current active Concierge workflows
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT id FROM workflow_entity WHERE name ILIKE '%Concierge Turn%';
" | while read -r oid; do
  [ -z "$oid" ] && continue
  docker exec -u node n8n_n8n n8n export:workflow --id="$oid" --output="/tmp/wf-$oid.json" 2>/dev/null || true
  docker cp "n8n_n8n:/tmp/wf-$oid.json" "$BACKUP_DIR/wf-$oid.json" 2>/dev/null || true
  echo "BACKED_UP=$oid"
done
echo "BACKUP_DIR=$BACKUP_DIR"

REAL_CRED_ID=$(docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT id FROM credentials_entity
WHERE name='$CRED_NAME' AND type='httpHeaderAuth'
ORDER BY \"updatedAt\" DESC NULLS LAST LIMIT 1;
")
echo "REAL_CRED_ID=$REAL_CRED_ID"
test -n "$REAL_CRED_ID"

docker exec n8n_postgres psql -U n8nuser -d n8n -v ON_ERROR_STOP=1 -c "
INSERT INTO shared_credentials (\"credentialsId\", \"projectId\", role)
SELECT '$REAL_CRED_ID', '$PROJECT_ID', 'credential:owner'
WHERE NOT EXISTS (
  SELECT 1 FROM shared_credentials
  WHERE \"credentialsId\"='$REAL_CRED_ID' AND \"projectId\"='$PROJECT_ID'
);
" >/dev/null

python3 - <<PY
import json
from pathlib import Path
wf = json.loads(Path("$WF_SRC").read_text(encoding="utf-8"))
items = wf if isinstance(wf, list) else [wf]
cred_id = "$REAL_CRED_ID"
for w in items:
    w["active"] = False
    w.pop("id", None)
    w.pop("versionId", None)
    for node in w.get("nodes") or []:
        creds = node.get("credentials") or {}
        if "httpHeaderAuth" in creds:
            creds["httpHeaderAuth"] = {"id": cred_id, "name": "$CRED_NAME"}
            node["credentials"] = creds
out = items if isinstance(wf, list) else items[0]
Path("/tmp/hs-concierge-wf-ready.json").write_text(json.dumps(out), encoding="utf-8")
print("WF_READY_OK nodes=", len(out.get("nodes") or out[0].get("nodes") or []))
PY

OLD_IDS=$(docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT id FROM workflow_entity WHERE name ILIKE '%Concierge Turn%';
" || true)
for oid in $OLD_IDS; do
  [ -z "$oid" ] && continue
  echo "DEACTIVATE_OLD=$oid"
  docker exec n8n_postgres psql -U n8nuser -d n8n -c "UPDATE workflow_entity SET active=false WHERE id='$oid';" || true
  docker exec n8n_postgres psql -U n8nuser -d n8n -c "
    DELETE FROM webhook_entity WHERE \"workflowId\"='$oid';
    DELETE FROM shared_workflow WHERE \"workflowId\"='$oid';
    DELETE FROM workflow_entity WHERE id='$oid';
  " || true
done

docker cp /tmp/hs-concierge-wf-ready.json n8n_n8n:/tmp/hs-concierge-wf-ready.json
docker exec -u node n8n_n8n n8n import:workflow --input=/tmp/hs-concierge-wf-ready.json --projectId="$PROJECT_ID"
docker exec -u node n8n_n8n rm -f /tmp/hs-concierge-wf-ready.json 2>/dev/null || true
rm -f /tmp/hs-concierge-wf-ready.json

WF_ID=$(docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT id FROM workflow_entity WHERE name ILIKE '%Concierge Turn%'
ORDER BY \"updatedAt\" DESC NULLS LAST LIMIT 1;
")
echo "WF_ID=$WF_ID"
test -n "$WF_ID"

docker exec n8n_postgres psql -U n8nuser -d n8n -c "
INSERT INTO shared_workflow (\"workflowId\", \"projectId\", role)
SELECT '$WF_ID', '$PROJECT_ID', 'workflow:owner'
WHERE NOT EXISTS (SELECT 1 FROM shared_workflow WHERE \"workflowId\"='$WF_ID');
" 2>/dev/null || true

docker exec -u node n8n_n8n n8n publish:workflow --id="$WF_ID" 2>/dev/null || true
docker exec n8n_postgres psql -U n8nuser -d n8n -v ON_ERROR_STOP=1 -c "
UPDATE workflow_entity SET active=true WHERE id='$WF_ID';
"
docker restart n8n_n8n
i=0
while [ "$i" -lt 45 ]; do
  i=$((i + 1))
  st=$(docker inspect -f '{{.State.Health.Status}}' n8n_n8n 2>/dev/null || echo starting)
  echo "n8n_health_t=$i $st"
  [ "$st" = "healthy" ] && break
  sleep 3
done

HOOK=$(docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT COALESCE(\"webhookPath\",'(none)') || '|' || COALESCE(method,'?') || '|wf=' || \"workflowId\"
FROM webhook_entity WHERE \"webhookPath\" ILIKE '%concierge%' OR \"webhookId\" ILIKE '%concierge%';
")
echo "HOOKS=${HOOK:-NONE}"
echo "ACTIVE_WF=$(docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "SELECT id||'|'||active FROM workflow_entity WHERE id='$WF_ID';")"

# Unauth probe from homestead_web → should be 401/403
set +e
UNAUTH=$(docker exec homestead_web wget -S -O /dev/null --timeout=10 \
  --header='Content-Type: application/json' \
  --post-data='{}' \
  http://n8n:5678/webhook/homestead-concierge-turn 2>&1 | awk '/HTTP\//{print $2; exit}')
echo "UNAUTH_HTTP=${UNAUTH:-none}"
echo "UPLOAD_DONE"
