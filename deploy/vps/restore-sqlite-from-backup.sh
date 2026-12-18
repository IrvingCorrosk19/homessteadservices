#!/bin/sh
set -e
BK=/opt/backups/homestead-pre-content-meta-20260922-103922/homestead.sqlite
test -f "$BK"
ls -lh "$BK"
python3 - <<'PY'
import sqlite3
c = sqlite3.connect("/opt/backups/homestead-pre-content-meta-20260922-103922/homestead.sqlite")
print("BK_INTEGRITY", c.execute("PRAGMA integrity_check").fetchone()[0])
print("BK_REQUESTS", c.execute("SELECT COUNT(*) FROM service_requests").fetchone()[0])
print("BK_APPOINTMENTS", c.execute("SELECT COUNT(*) FROM revenue_appointments").fetchone()[0])
print("BK_JOBS", c.execute("SELECT COUNT(*) FROM content_jobs").fetchone()[0])
tables = {row[0] for row in c.execute("SELECT name FROM sqlite_master WHERE type='table'")}
print("BK_HAS_CAMPAIGNS", "campaigns" in tables)
c.close()
PY
echo "=== stop web ==="
docker stop homestead_web
cp -a /opt/apps/homestead/data/homestead.sqlite /opt/apps/homestead/data/homestead.sqlite.malformed-20260922
rm -f /opt/apps/homestead/data/homestead.sqlite-wal /opt/apps/homestead/data/homestead.sqlite-shm
cp -a "$BK" /opt/apps/homestead/data/homestead.sqlite
chown 1001:1001 /opt/apps/homestead/data/homestead.sqlite
chmod 664 /opt/apps/homestead/data/homestead.sqlite
chown 1001:1001 /opt/apps/homestead/data
chmod 775 /opt/apps/homestead/data
python3 - <<'PY'
import sqlite3
c = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
print("LIVE_INTEGRITY", c.execute("PRAGMA integrity_check").fetchone()[0])
print("LIVE_REQUESTS", c.execute("SELECT COUNT(*) FROM service_requests").fetchone()[0])
print("LIVE_APPOINTMENTS", c.execute("SELECT COUNT(*) FROM revenue_appointments").fetchone()[0])
print("LIVE_JOBS", c.execute("SELECT COUNT(*) FROM content_jobs").fetchone()[0])
c.close()
PY
echo "=== start web ==="
docker start homestead_web
i=0
while [ "$i" -lt 20 ]; do
  i=$((i + 1))
  st=$(docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' homestead_web 2>/dev/null || echo unknown)
  echo "t=${i} status=${st}"
  echo "$st" | grep -q 'running healthy' && break
  sleep 3
done
curl -sS -o /dev/null -w "loopback:%{http_code}\n" http://127.0.0.1:3091/api/health
curl -sS -o /dev/null -w "public:%{http_code}\n" https://homestead.lat/api/health
echo RESTORE_OK
