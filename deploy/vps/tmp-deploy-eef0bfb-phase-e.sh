#!/bin/sh
set -eu
cd /opt/apps/homestead/deploy/vps
sed -i 's|^AI_CONCIERGE_AGENT_VERSION=.*|AI_CONCIERGE_AGENT_VERSION=v4|' .env
grep -E '^AI_CONCIERGE_AGENT_VERSION=' .env
docker compose --project-name homestead up -d --no-deps --force-recreate homestead_web
i=0
while [ "$i" -lt 40 ]; do
  i=$((i + 1))
  st=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' homestead_web)
  echo "web_t=$i $st"
  [ "$st" = "healthy" ] && break
  sleep 3
done
docker exec homestead_web sh -c 'echo AGENT_VERSION=${AI_CONCIERGE_AGENT_VERSION:-MISSING}; echo V4_URL_SET=$( [ -n "$N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL" ] && echo yes || echo no ); echo ENGINE=$AI_CONCIERGE_ENGINE'
echo "RUNNING_IMAGE=$(docker inspect homestead_web --format '{{.Image}}')"
echo "DEPLOYED_SHA=$(cat /opt/apps/homestead/DEPLOYED_SHA)"
wget -qO- -T 5 http://127.0.0.1:3091/api/health && echo HEALTH_OK
