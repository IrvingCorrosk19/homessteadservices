#!/bin/sh
set -eu
STAMP=$(date -u +%Y%m%d-%H%M%S)
cd /opt/apps/homestead/deploy/vps
IMG=$(docker inspect -f '{{.Image}}' homestead_web)
echo "CURRENT_IMAGE=$IMG"
docker tag homestead-homestead_web:latest "homestead-homestead_web:pre-concierge-conv-$STAMP" 2>/dev/null || \
  docker tag "$IMG" "homestead-homestead_web:pre-concierge-conv-$STAMP"
echo "ROLLBACK_TAG=homestead-homestead_web:pre-concierge-conv-$STAMP"
docker compose --project-name homestead build homestead_web
docker compose --project-name homestead up -d --no-deps --force-recreate homestead_web
i=0
while [ "$i" -lt 40 ]; do
  i=$((i + 1))
  st=$(docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' homestead_web 2>/dev/null || echo unknown)
  echo "t=$i status=$st"
  echo "$st" | grep -q 'running healthy' && break
  sleep 5
done
curl -sS -m 20 -o /dev/null -w "loopback_health:%{http_code}\n" http://127.0.0.1:3091/api/health || true
curl -sS -m 20 -o /dev/null -w "public_health:%{http_code}\n" https://homestead.lat/api/health || true
docker exec homestead_web printenv AI_CONCIERGE_ENGINE
docker exec homestead_web printenv AI_CONCIERGE_N8N_MODE
docker exec homestead_web sh -c 'test -f /app/src/lib/concierge/compose-conversational-ask.ts && echo COMPOSE_IN_IMAGE=yes || echo COMPOSE_IN_IMAGE=no; ls /app/.next 2>/dev/null | head -3'
echo "REBUILD_OK stamp=$STAMP"
