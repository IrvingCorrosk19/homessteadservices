#!/bin/sh
set -e
echo "=== perms before ==="
ls -ln /opt/apps/homestead/data/homestead.sqlite /opt/apps/homestead/data | head
docker exec homestead_web id
docker exec homestead_web ls -ln /app/data/homestead.sqlite
# Container user is homestead uid 1001
chown 1001:1001 /opt/apps/homestead/data/homestead.sqlite
chmod 664 /opt/apps/homestead/data/homestead.sqlite
# WAL/SHM if present
chown 1001:1001 /opt/apps/homestead/data/homestead.sqlite-wal /opt/apps/homestead/data/homestead.sqlite-shm 2>/dev/null || true
chown 1001:1001 /opt/apps/homestead/data
chmod 775 /opt/apps/homestead/data
echo "=== perms after ==="
ls -ln /opt/apps/homestead/data/homestead.sqlite
docker restart homestead_web
i=0
while [ "$i" -lt 20 ]; do
  i=$((i + 1))
  st=$(docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' homestead_web 2>/dev/null || echo unknown)
  echo "t=${i} status=${st}"
  echo "$st" | grep -q 'running healthy' && break
  sleep 3
done
curl -sS -o /dev/null -w "loopback:%{http_code}\n" http://127.0.0.1:3091/api/health
echo PERMS_OK
