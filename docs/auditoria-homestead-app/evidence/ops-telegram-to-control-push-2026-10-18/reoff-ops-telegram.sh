#!/usr/bin/env bash
set -eu
ENVF=""
for p in /opt/apps/homestead/deploy/vps/.env /opt/homestead/deploy/vps/.env /opt/apps/homestead/.env; do
  if [ -f "$p" ]; then ENVF="$p"; break; fi
done
if [ -z "$ENVF" ]; then
  echo "NO_ENV"
  exit 1
fi
echo "ENVF=$ENVF"
cp -a "$ENVF" "${ENVF}.bak-ops-telegram-reoff-$(date +%Y%m%d-%H%M%S)"
if grep -q "^OPS_TELEGRAM_ENABLED=" "$ENVF"; then
  sed -i "s/^OPS_TELEGRAM_ENABLED=.*/OPS_TELEGRAM_ENABLED=false/" "$ENVF"
else
  printf '\nOPS_TELEGRAM_ENABLED=false\n' >> "$ENVF"
fi
grep "^OPS_TELEGRAM_ENABLED=" "$ENVF"
COMPOSE_DIR=$(docker inspect homestead_web --format '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' 2>/dev/null || true)
echo "COMPOSE_DIR=$COMPOSE_DIR"
if [ -n "$COMPOSE_DIR" ] && [ -d "$COMPOSE_DIR" ]; then
  cd "$COMPOSE_DIR"
  docker compose --project-name homestead up -d --no-deps --force-recreate homestead_web
fi
sleep 10
echo -n "effective="
docker exec homestead_web printenv OPS_TELEGRAM_ENABLED
curl -sS -o /dev/null -w "health=%{http_code}\n" http://127.0.0.1:3000/api/health || true
