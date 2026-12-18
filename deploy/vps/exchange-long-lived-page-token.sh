#!/bin/sh
# Long-lived Page token: hidden prompts, no history, no logs of secrets.
set -eu
export HISTFILE=/dev/null
unset HISTFILE
python3 - <<'PY'
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
d = Path(f"/opt/backups/homestead-pre-longlived-token-{stamp}")
d.mkdir(parents=True, exist_ok=True)
src = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
dst = sqlite3.connect(str(d / "homestead.sqlite"))
src.backup(dst)
src.close()
c = sqlite3.connect(str(d / "homestead.sqlite"))
print("BACKUP_DIR", d)
print("SQLITE_INTEGRITY", c.execute("PRAGMA integrity_check").fetchone()[0])
print("REQUESTS", c.execute("SELECT COUNT(*) FROM service_requests").fetchone()[0])
print("APPOINTMENTS", c.execute("SELECT COUNT(*) FROM revenue_appointments").fetchone()[0])
print("CAMPAIGNS", c.execute("SELECT COUNT(*) FROM campaigns").fetchone()[0])
c.close()
PY
cd /opt/apps/homestead/deploy/vps
python3 /opt/apps/homestead/deploy/vps/exchange-long-lived-page-token.py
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
python3 /tmp/verify-meta-readonly.py
python3 - <<'PY'
import sqlite3
c = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
print("LIVE_INTEGRITY", c.execute("PRAGMA integrity_check").fetchone()[0])
print("LIVE_REQUESTS", c.execute("SELECT COUNT(*) FROM service_requests").fetchone()[0])
print("LIVE_APPOINTMENTS", c.execute("SELECT COUNT(*) FROM revenue_appointments").fetchone()[0])
print("LIVE_CAMPAIGNS", c.execute("SELECT COUNT(*) FROM campaigns").fetchone()[0])
c.close()
PY
echo LONG_LIVED_APPLY_OK
