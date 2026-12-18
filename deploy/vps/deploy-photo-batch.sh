#!/bin/sh
set -e
STAMP=$(date -u +%Y%m%d-%H%M%S)
DIR=/opt/backups/homestead-pre-photo-batch-$STAMP
mkdir -p "$DIR"
python3 -c "import sqlite3,sys; src=sqlite3.connect('/opt/apps/homestead/data/homestead.sqlite'); dst=sqlite3.connect(sys.argv[1]); src.backup(dst); src.close(); c=sqlite3.connect(sys.argv[1]); print('INTEGRITY', c.execute('PRAGMA integrity_check').fetchone()[0]); print('REQUESTS', c.execute('SELECT COUNT(*) FROM service_requests').fetchone()[0]); print('APPOINTMENTS', c.execute('SELECT COUNT(*) FROM revenue_appointments').fetchone()[0]); print('CONTENT_JOBS', c.execute('SELECT COUNT(*) FROM content_jobs').fetchone()[0]); c.close(); print('SQLITE_BACKUP_OK')" "$DIR/homestead.sqlite"
cp -a /opt/apps/homestead/deploy/vps/.env /tmp/homestead.env.preserve
cp -a /opt/apps/homestead/deploy/vps/.env "$DIR/env.preserve"
test -f /tmp/homestead-deploy.tar.gz
mkdir -p /opt/apps/homestead
tar -xzf /tmp/homestead-deploy.tar.gz -C /opt/apps/homestead --exclude='data' --exclude='deploy/vps/.env'
rm -f /tmp/homestead-deploy.tar.gz
mkdir -p /opt/apps/homestead/deploy/vps
cp -a /tmp/homestead.env.preserve /opt/apps/homestead/deploy/vps/.env
rm -f /tmp/homestead.env.preserve
test -f /opt/apps/homestead/src/lib/content-photo-batch.ts
test -f /opt/apps/homestead/src/app/api/internal/content/photo-batch-recover/route.ts
test -f /opt/apps/homestead/deploy/vps/.env
cd /opt/apps/homestead/deploy/vps
docker compose --project-name homestead build homestead_web
docker compose --project-name homestead up -d --no-deps --force-recreate homestead_web
i=0
while [ "$i" -lt 36 ]; do
  i=$((i + 1))
  st=$(docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' homestead_web 2>/dev/null || echo unknown)
  echo "t=${i} status=${st}"
  echo "$st" | grep -q 'running healthy' && break
  sleep 5
done
curl -sS -o /dev/null -w "loopback:%{http_code}\n" http://127.0.0.1:3091/api/health
curl -sS -o /dev/null -w "public:%{http_code}\n" https://homestead.lat/api/health
python3 - <<'PY'
import sqlite3
c=sqlite3.connect('/opt/apps/homestead/data/homestead.sqlite')
print('LIVE_REQUESTS', c.execute('SELECT COUNT(*) FROM service_requests').fetchone()[0])
print('LIVE_APPOINTMENTS', c.execute('SELECT COUNT(*) FROM revenue_appointments').fetchone()[0])
print('LIVE_INTEGRITY', c.execute('PRAGMA integrity_check').fetchone()[0])
print('LIVE_CONTENT_JOBS', c.execute('SELECT COUNT(*) FROM content_jobs').fetchone()[0])
c.close()
PY
echo "CONTENT_DRY_RUN=$(docker exec homestead_web printenv CONTENT_DRY_RUN)"
echo "CONTENT_MODE=$(docker exec homestead_web printenv CONTENT_MODE)"
echo "CONTENT_PUBLISH_ENABLED=$(docker exec homestead_web printenv CONTENT_PUBLISH_ENABLED)"
echo BACKUP_DIR=$DIR
echo DEPLOY_OK
