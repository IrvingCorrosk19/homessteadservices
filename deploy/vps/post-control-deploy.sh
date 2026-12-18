#!/bin/sh
set -eu
echo "=== nightly backup CRLF + verify ==="
python3 - <<'PY'
from pathlib import Path
p=Path("/opt/apps/homestead/deploy/vps/production-backup.sh")
text=p.read_bytes()
if b"\r\n" in text:
    p.write_bytes(text.replace(b"\r\n", b"\n"))
    print("STRIPPED_CRLF", p)
else:
    print("LF_OK", p)
PY
chown root:root /opt/apps/homestead/deploy/vps/production-backup.sh
chmod 750 /opt/apps/homestead/deploy/vps/production-backup.sh
head -1 /opt/apps/homestead/deploy/vps/production-backup.sh | od -c | head -1
if DATA_DIR=/opt/apps/homestead/data BACKUP_DIR=/opt/backups BACKUP_RETAIN_COUNT=7 \
  /opt/apps/homestead/deploy/vps/production-backup.sh; then
  echo NIGHTLY_BACKUP_OK
  ls -lt /opt/backups | head -6
else
  echo NIGHTLY_BACKUP_FAIL
fi
echo "=== env.local bake check ==="
ls -l /opt/apps/homestead/.env.local /opt/apps/homestead/deploy/vps/.env.local 2>/dev/null || echo "NO_HOST_ENV_LOCAL"
docker exec homestead_web sh -c 'printenv | grep -E "HOMESTEAD_CONTROL_ISOLATED|NODE_ENV|DATA_DIR|CONTENT_DRY_RUN|CONTENT_PUBLISH" || true'
echo "=== duplicate publishers ==="
docker ps --format '{{.Names}} {{.Status}}' | grep -i homestead || true
echo "=== recent logs sanitized ==="
docker logs --since 8m homestead_web 2>&1 | python3 - <<'PY'
import sys,re
pat=re.compile(r"(EAA[A-Za-z0-9]+|access_token=[^&\s]+|ADMIN_PASSWORD=.*|META_PAGE_ACCESS_TOKEN=.*)", re.I)
n=0
for line in sys.stdin:
    if re.search(r"error|Error|failed|FATAL|ControlIntake|ContentPublish|AdminLogin", line):
        print(pat.sub("[REDACTED]", line.rstrip())[:240])
        n += 1
        if n>=40: break
print("LOG_LINES", n)
PY
echo "=== migrations ==="
python3 - <<'PY'
import sqlite3
c=sqlite3.connect('/opt/apps/homestead/data/homestead.sqlite')
print('tables', [r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('admin_sessions','control_intake_items','control_action_receipts')").fetchall()])
print('integrity', c.execute('PRAGMA integrity_check').fetchone()[0])
print('jobs', c.execute('SELECT COUNT(*) FROM content_jobs').fetchone()[0])
print('scheduled', c.execute("SELECT COUNT(*) FROM content_jobs WHERE status='SCHEDULED'").fetchone()[0])
c.close()
PY
echo POST_OK
