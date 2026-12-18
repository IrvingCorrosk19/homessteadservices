#!/bin/sh
# READ-ONLY backup for n8n master audit. Does not restart, delete, or mutate workflows.
set -e
STAMP=$(TZ=America/Panama date +%Y%m%d-%H%M)
DIR=/opt/backups/n8n/master-audit-$STAMP
mkdir -p "$DIR/workflow-export" "$DIR/homestead" "$DIR/config"
echo "BACKUP_DIR=$DIR"
echo "STAMP=$STAMP"

echo "=== N8N CONTAINERS ==="
docker ps --filter name=n8n --format "{{.Names}} {{.Status}} {{.Image}}" | tee "$DIR/containers.txt"

echo "=== PG DUMP ==="
docker exec n8n_postgres pg_dump -U n8nuser -Fc -d n8n -f /tmp/n8n-master-audit.dump
docker cp n8n_postgres:/tmp/n8n-master-audit.dump "$DIR/n8n.dump"
ENTRIES=$(docker exec n8n_postgres pg_restore -l /tmp/n8n-master-audit.dump | grep -c "^[0-9]" || true)
docker exec n8n_postgres rm -f /tmp/n8n-master-audit.dump
chmod 600 "$DIR/n8n.dump"
DUMP_BYTES=$(wc -c < "$DIR/n8n.dump")
echo "DUMP_BYTES=$DUMP_BYTES"
echo "PG_RESTORE_ENTRIES=$ENTRIES"
echo "$DUMP_BYTES" > "$DIR/n8n.dump.bytes"
echo "$ENTRIES" > "$DIR/n8n.dump.entries"

echo "=== WORKFLOW EXPORT ==="
if docker exec -u node n8n_n8n n8n export:workflow --all --output=/tmp/all-workflows.json; then
  docker cp n8n_n8n:/tmp/all-workflows.json "$DIR/workflow-export/all-workflows.json"
  docker exec n8n_n8n rm -f /tmp/all-workflows.json
  chmod 600 "$DIR/workflow-export/all-workflows.json"
  echo "WORKFLOW_EXPORT=OK"
  wc -c "$DIR/workflow-export/all-workflows.json"
else
  echo "WORKFLOW_EXPORT=CLI_FAILED"
fi

echo "=== COMPOSE / CONFIG (no secret values) ==="
WORKDIR=$(docker inspect n8n_n8n --format '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' 2>/dev/null || true)
COMPOSE_PROJECT=$(docker inspect n8n_n8n --format '{{index .Config.Labels "com.docker.compose.project"}}' 2>/dev/null || true)
echo "N8N_COMPOSE_DIR=$WORKDIR" | tee "$DIR/config/compose-location.txt"
echo "N8N_COMPOSE_PROJECT=$COMPOSE_PROJECT" | tee -a "$DIR/config/compose-location.txt"
if [ -n "$WORKDIR" ] && [ -f "$WORKDIR/docker-compose.yml" ]; then
  cp "$WORKDIR/docker-compose.yml" "$DIR/config/docker-compose.yml"
fi
if [ -n "$WORKDIR" ] && [ -f "$WORKDIR/docker-compose.yaml" ]; then
  cp "$WORKDIR/docker-compose.yaml" "$DIR/config/docker-compose.yaml"
fi
# Copy .env KEY NAMES only
if [ -n "$WORKDIR" ] && [ -f "$WORKDIR/.env" ]; then
  awk -F= '/^[A-Za-z_][A-Za-z0-9_]*=/{print $1}' "$WORKDIR/.env" > "$DIR/config/n8n-env-keys.txt"
fi
if [ -f /opt/apps/homestead/deploy/vps/.env ]; then
  awk -F= '/^[A-Za-z_][A-Za-z0-9_]*=/{print $1}' /opt/apps/homestead/deploy/vps/.env > "$DIR/config/homestead-env-keys.txt"
fi

echo "=== HOMESTEAD SQLITE SNAPSHOT ==="
python3 - <<PY
import sqlite3, os
src_path = "/opt/apps/homestead/data/homestead.sqlite"
dst_path = "$DIR/homestead/homestead.sqlite"
os.makedirs(os.path.dirname(dst_path), exist_ok=True)
src = sqlite3.connect(src_path)
dst = sqlite3.connect(dst_path)
with dst:
    src.backup(dst)
src.close()
check = sqlite3.connect(dst_path)
print("SQLITE_INTEGRITY", check.execute("PRAGMA integrity_check").fetchone()[0])
for table in ("service_requests", "revenue_appointments", "content_jobs", "concierge_conversations"):
    try:
        print(table.upper(), check.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0])
    except Exception as exc:
        print(table.upper(), "MISSING", type(exc).__name__)
check.close()
print("SQLITE_BACKUP_OK")
PY
chmod 600 "$DIR/homestead/homestead.sqlite"

echo "=== HEALTH ==="
docker exec n8n_n8n wget -qO- http://localhost:5678/healthz || echo N8N_HEALTHZ_FAIL
curl -sS -o /dev/null -w "n8n_public:%{http_code}\n" https://n8n.autonomousflow.lat/healthz || true
curl -sS -o /dev/null -w "homestead:%{http_code}\n" https://homestead.lat/ || true
curl -sS -o /dev/null -w "homestead_loopback:%{http_code}\n" http://127.0.0.1:3091/ || true

ls -lh "$DIR" "$DIR/workflow-export" "$DIR/homestead" "$DIR/config" || true
echo "BACKUP_COMPLETE $DIR"
echo "$DIR" > /tmp/n8n-master-audit-dir.txt
