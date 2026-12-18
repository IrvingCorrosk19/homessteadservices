#!/bin/sh
set -eu
echo "=== MOUNTS ==="
docker inspect homestead_web --format '{{range .Mounts}}{{.Source}} -> {{.Destination}}{{println}}{{end}}'
echo "=== FIND SQLITE ==="
# common paths
for p in /opt/homestead/data/homestead.sqlite /srv/homestead/data/homestead.sqlite /var/lib/docker/volumes/*/_data/homestead.sqlite; do
  if [ -f "$p" ]; then echo "FOUND $p"; fi
done
# from mount destinations
docker exec homestead_web sh -c 'ls -la /data/*.sqlite 2>/dev/null || ls -la /app/data/*.sqlite 2>/dev/null || find / -name homestead.sqlite 2>/dev/null | head -5'
echo "=== TURN TABLES VIA SQLITE3 IN CONTAINER ==="
docker exec homestead_web sh -c 'command -v sqlite3; command -v node'
