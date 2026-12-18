#!/bin/sh
set -e
cd /opt/apps/homestead/deploy/vps
python3 /tmp/prepare-meta-ids.py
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
python3 - <<'PY'
import sqlite3
c = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
print("LIVE_INTEGRITY", c.execute("PRAGMA integrity_check").fetchone()[0])
print("LIVE_REQUESTS", c.execute("SELECT COUNT(*) FROM service_requests").fetchone()[0])
print("LIVE_APPOINTMENTS", c.execute("SELECT COUNT(*) FROM revenue_appointments").fetchone()[0])
print("LIVE_CAMPAIGNS", c.execute("SELECT COUNT(*) FROM campaigns").fetchone()[0])
c.close()
PY
echo APPLY_IDS_OK
