#!/usr/bin/env bash
# Deploy OPS_TELEGRAM gate (synced files) + OPS_TELEGRAM_ENABLED=false.
# Does not touch n8n workflows or content Telegram.
set -euo pipefail
APP=/opt/apps/homestead
VPS=$APP/deploy/vps
cd "$VPS"

echo "=== PREFLIGHT ==="
test -f "$APP/src/lib/ops-telegram-gate.ts"
grep -q 'OPS_TELEGRAM_ENABLED' "$VPS/docker-compose.yml"
grep -q 'isOpsTelegramEnabled' "$APP/src/lib/automation-dispatch.ts"
grep -q 'isOpsTelegramEnabled' "$APP/src/lib/n8n.ts"
grep -q 'isOpsTelegramEnabled' "$APP/src/lib/revenue-telegram.ts"

echo "=== BACKUP ==="
sh ./backup-before-concierge-n8n.sh
BACKUP_DIR=$(cat /opt/backups/concierge-n8n-pre-LATEST.path)
echo "BACKUP_DIR=$BACKUP_DIR"
test -f "$BACKUP_DIR/homestead/homestead.sqlite"
test -f "$BACKUP_DIR/manifest.json"

STAMP=$(TZ=America/Panama date +%Y%m%d-%H%M%S)
PREV_IMG=$(docker inspect homestead_web --format '{{.Image}}')
echo "PREV_IMG=$PREV_IMG"
docker tag homestead-homestead_web:latest "homestead-homestead_web:pre-ops-telegram-off-$STAMP"
echo "PRE_TAG=homestead-homestead_web:pre-ops-telegram-off-$STAMP"

# Free a bit of disk before build (keep pre-tag)
docker image prune -f >/dev/null || true

echo "=== ENV ==="
cp -a .env ".env.bak-ops-telegram-$STAMP"
if grep -q '^OPS_TELEGRAM_ENABLED=' .env; then
  sed -i 's/^OPS_TELEGRAM_ENABLED=.*/OPS_TELEGRAM_ENABLED=false/' .env
else
  printf '\nOPS_TELEGRAM_ENABLED=false\n' >> .env
fi
grep '^OPS_TELEGRAM_ENABLED=' .env

echo "=== BUILD ==="
docker compose --project-name homestead build homestead_web
docker compose --project-name homestead up -d --no-deps --force-recreate homestead_web

echo "df959066b19856b901896c5dfae213b2f980e9f2" > "$APP/DEPLOYED_SHA"

i=0
while [ "$i" -lt 50 ]; do
  i=$((i + 1))
  st=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' homestead_web 2>/dev/null || echo starting)
  echo "web_health_t=$i $st"
  [ "$st" = "healthy" ] && break
  sleep 3
done

echo "=== EFFECTIVE ==="
docker exec homestead_web sh -c 'echo OPS_TELEGRAM_ENABLED=${OPS_TELEGRAM_ENABLED:-MISSING}; echo CONTROL_PUSH_ENABLED=${CONTROL_PUSH_ENABLED:-MISSING}; echo CONTROL_PUSH_SUBJECT=${CONTROL_PUSH_SUBJECT_ID:-MISSING}; echo AUTOMATION_DISPATCH=${AUTOMATION_DISPATCH_ENABLED:-MISSING}; echo TELEGRAM_BOT_SET=$([ -n "$TELEGRAM_BOT_TOKEN" ] && echo yes || echo no); echo N8N_HOMESTEAD_SET=$([ -n "$N8N_HOMESTEAD_WEBHOOK_URL" ] && echo yes || echo no); echo N8N_CONTROL_PUSH_SET=$([ -n "$N8N_CONTROL_PUSH_WEBHOOK_URL" ] && echo yes || echo no); test -f /app/src/lib/ops-telegram-gate.ts && echo GATE_FILE=yes || echo GATE_FILE=no'
# Confirm gate is in the built image (not just host bind — code is COPY'd in Dockerfile)
docker exec homestead_web node -e 'const fs=require("fs"); const p="/app/src/lib/ops-telegram-gate.ts"; console.log("gate_exists="+fs.existsSync(p)); if(fs.existsSync(p)) console.log(fs.readFileSync(p,"utf8").split("\n")[0]);'
CODE=$(wget -qO- -T 8 http://127.0.0.1:3091/api/health >/dev/null && echo 200 || echo fail)
echo "HEALTH_HTTP=$CODE"
echo "RUNNING_IMAGE=$(docker inspect homestead_web --format '{{.Image}}')"
echo "DEPLOYED_SHA=$(cat $APP/DEPLOYED_SHA)"
echo "BACKUP_DIR=$BACKUP_DIR"
echo "PRE_TAG=homestead-homestead_web:pre-ops-telegram-off-$STAMP"
echo "DEPLOY_OK"
