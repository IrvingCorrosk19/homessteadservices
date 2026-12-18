#!/bin/sh
set -e
STAMP=$(date -u +%Y%m%d-%H%M%S)
DIR=/opt/backups/homestead-pre-content-live-$STAMP
mkdir -p "$DIR"
python3 -c "import sqlite3,sys; src=sqlite3.connect('/opt/apps/homestead/data/homestead.sqlite'); dst=sqlite3.connect(sys.argv[1]); src.backup(dst); src.close(); c=sqlite3.connect(sys.argv[1]); print('INTEGRITY', c.execute('PRAGMA integrity_check').fetchone()[0]); print('REQUESTS', c.execute('SELECT COUNT(*) FROM service_requests').fetchone()[0]); c.close(); print('SQLITE_BACKUP_OK')" "$DIR/homestead.sqlite"
echo BACKUP_DIR=$DIR
python3 /tmp/activate-content-live.py
