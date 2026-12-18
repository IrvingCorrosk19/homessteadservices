#!/bin/sh
# Complete Concierge n8n go-live Phases 3–7 on VPS.
# Does not print secret values.
set -eu

APP=/opt/apps/homestead
ENV_FILE="$APP/deploy/vps/.env"
WF_SRC="$APP/n8n/homestead-n8n-concierge-turn.prod.json"
CRED_NAME="Homestead Concierge Internal"
CRED_ID="hsconciergeinternal01"
VAR_KEY="HOMESTEAD_INTERNAL_BASE"
VAR_VAL="http://homestead_web:3000"
WEBHOOK_URL="http://n8n:5678/webhook/homestead-concierge-turn"
HEADER_NAME="x-homestead-internal-secret"
PROJECT_ID="mK7TAeqEmllx87Gd"

echo "=== CONCIERGE N8N GO-LIVE activate ==="
echo "at=$(TZ=America/Panama date -Iseconds)"

test -f "$ENV_FILE"
test -f "$WF_SRC"

# --- secret: reuse or generate (value never echoed) ---
python3 - <<'PY'
from pathlib import Path
import secrets
p = Path("/opt/apps/homestead/deploy/vps/.env")
text = p.read_text(encoding="utf-8", errors="replace")
secret = ""
for line in text.splitlines():
    if line.startswith("CONCIERGE_INTERNAL_SECRET="):
        secret = line.split("=", 1)[1].strip().strip('"').strip("'")
        break
status = "REUSED"
if not secret or secret.startswith("replace-"):
    secret = secrets.token_hex(32)
    status = "GENERATED"
    lines = [l for l in text.splitlines() if not l.startswith("CONCIERGE_INTERNAL_SECRET=")]
    lines.append(f"CONCIERGE_INTERNAL_SECRET={secret}")
    p.write_text("\n".join(lines) + "\n", encoding="utf-8")
Path("/tmp/hs-concierge.secret").write_text(secret, encoding="utf-8")
Path("/tmp/hs-concierge.secret").chmod(0o600)
print(f"SECRET_STATUS={status} len={len(secret)}")
PY
SECRET=$(cat /tmp/hs-concierge.secret)

# Ensure env keys (engine stays legacy until Phase 6)
python3 - <<PY
from pathlib import Path
p = Path("$ENV_FILE")
wanted = {
    "AI_CONCIERGE_ENGINE": "legacy",
    "AI_CONCIERGE_N8N_MODE": "remote",
    "N8N_CONCIERGE_TURN_WEBHOOK_URL": "$WEBHOOK_URL",
    "AI_CONCIERGE_ENABLED": "true",
    "AI_CONCIERGE_DRY_RUN": "false",
    "AI_CONCIERGE_CREATE_LEADS": "true",
    "AI_CONCIERGE_TURN_TIMEOUT_MS": "45000",
}
lines = p.read_text(encoding="utf-8", errors="replace").splitlines()
keys=set(); out=[]
for line in lines:
    if "=" not in line or line.lstrip().startswith("#"):
        out.append(line); continue
    k = line.split("=",1)[0]
    if k in wanted:
        out.append(f"{k}={wanted[k]}"); keys.add(k)
    else:
        out.append(line)
for k,v in wanted.items():
    if k not in keys:
        out.append(f"{k}={v}")
p.write_text("\n".join(out)+"\n", encoding="utf-8")
print("ENV_KEYS_OK")
PY

# --- n8n global variable ---
python3 - <<PY
import subprocess, uuid
key="$VAR_KEY"; val="$VAR_VAL"
exists = subprocess.check_output([
  "docker","exec","n8n_postgres","psql","-U","n8nuser","-d","n8n","-At","-c",
  f"SELECT id FROM variables WHERE key='{key}' AND \"projectId\" IS NULL LIMIT 1;"
], text=True).strip()
if exists:
    subprocess.check_call([
      "docker","exec","n8n_postgres","psql","-U","n8nuser","-d","n8n","-v","ON_ERROR_STOP=1","-c",
      f"UPDATE variables SET value='{val}', type='string' WHERE id='{exists}';"
    ])
    print(f"VAR|UPDATED|{exists}")
else:
    vid = str(uuid.uuid4())
    subprocess.check_call([
      "docker","exec","n8n_postgres","psql","-U","n8nuser","-d","n8n","-v","ON_ERROR_STOP=1","-c",
      f"INSERT INTO variables (id, key, value, type) VALUES ('{vid}', '{key}', '{val}', 'string');"
    ])
    print(f"VAR|INSERTED|{vid}")
PY

# --- credential import (encrypted by n8n) ---
python3 - <<PY
import json
from pathlib import Path
secret = Path("/tmp/hs-concierge.secret").read_text(encoding="utf-8").strip()
payload = [{
  "id": "$CRED_ID",
  "name": "$CRED_NAME",
  "type": "httpHeaderAuth",
  "data": {"name": "$HEADER_NAME", "value": secret},
}]
Path("/tmp/hs-concierge-cred.json").write_text(json.dumps(payload), encoding="utf-8")
print("CRED_JSON_OK")
PY
docker cp /tmp/hs-concierge-cred.json n8n_n8n:/tmp/hs-concierge-cred.json
docker exec -u node n8n_n8n n8n import:credentials --input=/tmp/hs-concierge-cred.json
docker exec -u node n8n_n8n rm -f /tmp/hs-concierge-cred.json 2>/dev/null || true
rm -f /tmp/hs-concierge-cred.json

REAL_CRED_ID=$(docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT id FROM credentials_entity
WHERE name='$CRED_NAME' AND type='httpHeaderAuth'
ORDER BY \"updatedAt\" DESC NULLS LAST LIMIT 1;
")
echo "REAL_CRED_ID=$REAL_CRED_ID"
test -n "$REAL_CRED_ID"

# Share credential to personal project
docker exec n8n_postgres psql -U n8nuser -d n8n -v ON_ERROR_STOP=1 -c "
INSERT INTO shared_credentials (\"credentialsId\", \"projectId\", role)
SELECT '$REAL_CRED_ID', '$PROJECT_ID', 'credential:owner'
WHERE NOT EXISTS (
  SELECT 1 FROM shared_credentials
  WHERE \"credentialsId\"='$REAL_CRED_ID' AND \"projectId\"='$PROJECT_ID'
);
"

# --- prepare + import workflow ---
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

# Remove prior Concierge Turn workflows
OLD_IDS=$(docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT id FROM workflow_entity WHERE name ILIKE '%Concierge Turn%';
" || true)
for oid in $OLD_IDS; do
  [ -z "$oid" ] && continue
  echo "DELETE_OLD_WF=$oid"
  docker exec n8n_postgres psql -U n8nuser -d n8n -c "
    DELETE FROM webhook_entity WHERE \"workflowId\"='$oid';
    DELETE FROM shared_workflow WHERE \"workflowId\"='$oid';
    DELETE FROM workflow_history WHERE \"workflowId\"='$oid';
    DELETE FROM workflow_entity WHERE id='$oid';
  " 2>/dev/null || docker exec n8n_postgres psql -U n8nuser -d n8n -c "
    DELETE FROM webhook_entity WHERE \"workflowId\"='$oid';
    DELETE FROM shared_workflow WHERE \"workflowId\"='$oid';
    DELETE FROM workflow_entity WHERE id='$oid';
  " || true
done

docker cp /tmp/hs-concierge-wf-ready.json n8n_n8n:/tmp/hs-concierge-wf-ready.json
docker exec -u node n8n_n8n n8n import:workflow --input=/tmp/hs-concierge-wf-ready.json --projectId="$PROJECT_ID"
docker exec n8n_n8n rm -f /tmp/hs-concierge-wf-ready.json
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

# Phase 5: activate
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

# Unauthorized should fail
set +e
UNAUTH_CODE=$(docker exec homestead_web wget -S -O /dev/null --timeout=10 \
  --header='Content-Type: application/json' \
  --post-data='{"turnId":"probe","conversationId":"probe"}' \
  "$WEBHOOK_URL" 2>&1 | awk '/HTTP\//{code=$2} END{print code+0}')
set -e
echo "UNAUTH_HTTP=$UNAUTH_CODE"

# Phase 6: flip engine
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

# Authorized probe (expect not 401/403)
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

# Nightly backup cron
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

# Final probe
sh "$APP/deploy/vps/verify-n8n-vars-readonly.sh" | tee /tmp/n8n-vars-probe-post.txt | tail -40

rm -f /tmp/hs-concierge.secret
echo "GO_LIVE_DONE wf=$WF_ID cred=$REAL_CRED_ID unauth=$UNAUTH_CODE auth=$AUTH_CODE"
