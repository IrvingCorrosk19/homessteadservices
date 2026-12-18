#!/bin/sh
set -eu
APP=/opt/apps/homestead
ENV_FILE="$APP/deploy/vps/.env"
WF_SRC="$APP/n8n/homestead-n8n-concierge-turn.prod.json"
CRED_NAME="Homestead Concierge Internal"
WEBHOOK_URL="http://n8n:5678/webhook/homestead-concierge-turn"
PROJECT_ID="mK7TAeqEmllx87Gd"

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
"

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
print("WF_READY_OK")
PY

OLD_IDS=$(docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT id FROM workflow_entity WHERE name ILIKE '%Concierge Turn%';
" || true)
for oid in $OLD_IDS; do
  [ -z "$oid" ] && continue
  echo "DELETE_OLD_WF=$oid"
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

set +e
UNAUTH_CODE=$(docker exec homestead_web wget -S -O /dev/null --timeout=10 \
  --header='Content-Type: application/json' \
  --post-data='{"turnId":"probe","conversationId":"probe"}' \
  "$WEBHOOK_URL" 2>&1 | awk '/HTTP\//{code=$2} END{print code+0}')
set -e
echo "UNAUTH_HTTP=$UNAUTH_CODE"

python3 - <<'PY'
from pathlib import Path
p = Path("/opt/apps/homestead/deploy/vps/.env")
lines=[]; seen=False
for line in p.read_text(encoding="utf-8", errors="replace").splitlines():
    if line.startswith("AI_CONCIERGE_ENGINE="):
        lines.append("AI_CONCIERGE_ENGINE=n8n"); seen=True
    else:
        lines.append(line)
if not seen:
    lines.append("AI_CONCIERGE_ENGINE=n8n")
p.write_text("\n".join(lines)+"\n", encoding="utf-8")
print("ENGINE_FLIP=n8n")
PY

cd "$APP/deploy/vps"
docker compose --project-name homestead up -d --no-deps --force-recreate homestead_web
i=0
while [ "$i" -lt 40 ]; do
  i=$((i + 1))
  st=$(docker inspect -f '{{.State.Status}} {{.State.Health.Status}}' homestead_web 2>/dev/null || echo unknown)
  echo "web_t=$i $st"
  case "$st" in
    *healthy*) break ;;
  esac
  sleep 4
done

echo "ENGINE_NOW=$(docker exec homestead_web printenv AI_CONCIERGE_ENGINE)"
echo "MODE_NOW=$(docker exec homestead_web printenv AI_CONCIERGE_N8N_MODE)"
docker exec homestead_web sh -c 'v=$(printenv N8N_CONCIERGE_TURN_WEBHOOK_URL); [ -n "$v" ] && echo WEBHOOK=SET || echo WEBHOOK=MISSING'
docker exec homestead_web sh -c 'v=$(printenv CONCIERGE_INTERNAL_SECRET); [ -n "$v" ] && echo SECRET=SET || echo SECRET=MISSING'

curl -sS -m 20 -o /dev/null -w "loopback_health:%{http_code}\n" http://127.0.0.1:3091/api/health
curl -sS -m 20 -o /dev/null -w "loopback_ready:%{http_code}\n" http://127.0.0.1:3091/api/ready
curl -sS -m 20 -o /dev/null -w "public_health:%{http_code}\n" https://homestead.lat/api/health

docker exec homestead_web sh -c 'wget -qO- --timeout=5 http://n8n:5678/healthz >/dev/null && echo HS_TO_N8N=OK || echo HS_TO_N8N=FAIL'
docker exec n8n_n8n sh -c 'wget -qO- --timeout=5 http://homestead_web:3000/api/health >/dev/null && echo N8N_TO_HS=OK || echo N8N_TO_HS=FAIL'

set +e
AUTH_CODE=$(docker exec homestead_web sh -c '
SECRET=$(printenv CONCIERGE_INTERNAL_SECRET)
wget -S -O /dev/null --timeout=20 \
  --header="Content-Type: application/json" \
  --header="x-homestead-internal-secret: $SECRET" \
  --post-data='"'"'{"turnId":"smoke-missing","conversationId":"smoke-missing"}'"'"' \
  http://n8n:5678/webhook/homestead-concierge-turn 2>&1' | awk '/HTTP\//{code=$2} END{print code+0}')
set -e
echo "AUTH_HTTP=$AUTH_CODE"

if ! crontab -l 2>/dev/null | grep -Fq "homestead-production-backup"; then
  TMPC=$(mktemp)
  crontab -l 2>/dev/null > "$TMPC" || true
  echo "15 4 * * * DATA_DIR=/opt/apps/homestead/data BACKUP_DIR=/opt/backups BACKUP_RETAIN_COUNT=7 /opt/apps/homestead/deploy/vps/production-backup.sh >> /var/log/homestead-production-backup.log 2>&1 # homestead-production-backup" >> "$TMPC"
  crontab "$TMPC"
  rm -f "$TMPC"
  echo "CRON_BACKUP=INSTALLED"
else
  echo "CRON_BACKUP=PRESENT"
fi

sh "$APP/deploy/vps/verify-n8n-vars-readonly.sh" | tee /tmp/n8n-vars-probe-post.txt | tail -50
rm -f /tmp/hs-concierge.secret
echo "GO_LIVE_DONE wf=$WF_ID cred=$REAL_CRED_ID unauth=$UNAUTH_CODE auth=$AUTH_CODE"