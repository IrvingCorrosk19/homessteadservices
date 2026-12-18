#!/bin/sh
# Phase B/C: compose+env (desired=v2) + deploy candidate image. Does not touch n8n WFs.
set -eu
APP=/opt/apps/homestead/deploy/vps
cd "$APP"

# --- env upsert (no secrets printed) ---
upsert_env() {
  key="$1"
  val="$2"
  if grep -q "^${key}=" .env 2>/dev/null; then
    sed -i "s|^${key}=.*|${key}=${val}|" .env
  else
    printf '\n%s=%s\n' "$key" "$val" >> .env
  fi
  echo "ENV_SET=$key"
}

upsert_env AI_CONCIERGE_AGENT_VERSION v2
upsert_env N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL 'http://n8n:5678/webhook/homestead-concierge-turn-v4'
upsert_env AI_CONCIERGE_TURN_TIMEOUT_MS 90000
# Ensure engine stays n8n remote (prod already)
grep -q '^AI_CONCIERGE_ENGINE=' .env && sed -i 's|^AI_CONCIERGE_ENGINE=.*|AI_CONCIERGE_ENGINE=n8n|' .env || true
grep -q '^AI_CONCIERGE_N8N_MODE=' .env && sed -i 's|^AI_CONCIERGE_N8N_MODE=.*|AI_CONCIERGE_N8N_MODE=remote|' .env || true

echo "ENV_CHECK:"
grep -E '^(AI_CONCIERGE_AGENT_VERSION|N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL|AI_CONCIERGE_TURN_TIMEOUT_MS|AI_CONCIERGE_ENGINE|AI_CONCIERGE_N8N_MODE)=' .env

# --- compose must include passthrough keys ---
grep -q 'AI_CONCIERGE_AGENT_VERSION' docker-compose.yml
grep -q 'N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL' docker-compose.yml
echo COMPOSE_KEYS=ok

STAMP=$(TZ=America/Panama date +%Y%m%d-%H%M%S)
docker tag homestead-homestead_web:latest "homestead-homestead_web:pre-booking-coherence-$STAMP"
echo "PRE_TAG=homestead-homestead_web:pre-booking-coherence-$STAMP"

docker tag homestead-homestead_web:candidate-eef0bfb homestead-homestead_web:latest
IMG=$(docker image inspect homestead-homestead_web:latest --format '{{.Id}}')
echo "LATEST_ID=$IMG"
test "$IMG" = "sha256:535037c763c6372b9b120bb4a7c26734d681a550532ed22cff677082f8b231e7"

docker compose --project-name homestead up -d --no-deps --force-recreate homestead_web
echo eef0bfbaa59e31c0e906eb0760e24e29d30392ff > /opt/apps/homestead/DEPLOYED_SHA

i=0
while [ "$i" -lt 40 ]; do
  i=$((i + 1))
  st=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' homestead_web 2>/dev/null || echo starting)
  echo "web_health_t=$i $st"
  [ "$st" = "healthy" ] && break
  sleep 3
done

echo "EFFECTIVE:"
docker exec homestead_web sh -c 'echo AGENT_VERSION=${AI_CONCIERGE_AGENT_VERSION:-MISSING}; echo V4_URL_SET=$( [ -n "$N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL" ] && echo yes || echo no ); echo ENGINE=$AI_CONCIERGE_ENGINE; echo TIMEOUT=$AI_CONCIERGE_TURN_TIMEOUT_MS; echo MODE=$AI_CONCIERGE_N8N_MODE; test -f /app/src/lib/concierge/agent-turn.ts && echo AGENT_TURN=yes || echo AGENT_TURN=no'
CODE=$(wget -qO- -T 5 http://127.0.0.1:3091/api/health >/dev/null && echo 200 || echo fail)
echo "HEALTH_HTTP=$CODE"
echo "DEPLOYED_SHA=$(cat /opt/apps/homestead/DEPLOYED_SHA)"
echo "RUNNING_IMAGE=$(docker inspect homestead_web --format '{{.Image}}')"
