#!/bin/sh
set -eu
cd /opt/apps/homestead/deploy/vps
sh ./backup-before-concierge-n8n.sh
BACKUP_DIR=$(cat /opt/backups/concierge-n8n-pre-LATEST.path)
echo "BACKUP_DIR=$BACKUP_DIR"
test -f "$BACKUP_DIR/homestead/homestead.sqlite"
test -f "$BACKUP_DIR/manifest.json"
test -f "$BACKUP_DIR/n8n/n8n.dump"
test -f "$BACKUP_DIR/images/previous-runtime.txt"
python3 - <<PY
import json, sqlite3
p="$BACKUP_DIR/homestead/homestead.sqlite"
c=sqlite3.connect(p)
assert c.execute("PRAGMA integrity_check").fetchone()[0]=="ok"
c.close()
m=json.load(open("$BACKUP_DIR/manifest.json"))
assert m.get("integrity")=="ok"
print("BACKUP_INTEGRITY_OK", m.get("sqlite_sha256","")[:16], m.get("counts"))
PY
ls -la "$BACKUP_DIR"
echo "BACKUP_OK=$BACKUP_DIR"
