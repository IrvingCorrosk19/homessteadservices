#!/bin/sh
set -e
cd /opt/apps/homestead/deploy/vps
python3 /tmp/install-meta-token-file.py /tmp/meta-page.token
rm -f /tmp/meta-page.token
docker compose --project-name homestead up -d --no-build --force-recreate homestead_web
i=0
while [ "$i" -lt 24 ]; do
  i=$((i + 1))
  st=$(docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' homestead_web 2>/dev/null || echo unknown)
  echo "t=${i} status=${st}"
  echo "$st" | grep -q 'running healthy' && break
  sleep 3
done
echo "CONTENT_DRY_RUN=$(docker exec homestead_web printenv CONTENT_DRY_RUN)"
echo "CONTENT_MODE=$(docker exec homestead_web printenv CONTENT_MODE)"
echo "FACEBOOK_PAGE_ID=$(docker exec homestead_web printenv FACEBOOK_PAGE_ID)"
echo "INSTAGRAM_ACCOUNT_ID=$(docker exec homestead_web printenv INSTAGRAM_ACCOUNT_ID)"
tok=$(docker exec homestead_web printenv META_PAGE_ACCESS_TOKEN || true)
if [ -n "$tok" ]; then echo "META_PAGE_ACCESS_TOKEN=SET"; else echo "META_PAGE_ACCESS_TOKEN=EMPTY"; fi
curl -sS -o /dev/null -w "loopback:%{http_code}\n" http://127.0.0.1:3091/api/health
echo APPLY_TOKEN_OK
