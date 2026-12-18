#!/bin/sh
set -eu
echo "=== sample variables ==="
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "SELECT id,key,type,COALESCE(\"projectId\",'(global)') FROM variables ORDER BY key;"
echo "=== shared_credentials for FCM ==="
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "SELECT \"credentialsId\", \"projectId\", role FROM shared_credentials LIMIT 10;"
echo "=== projects ==="
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "SELECT id,name,type FROM project ORDER BY type,name;"
echo "=== webhook entity cols ==="
docker exec n8n_postgres psql -U n8nuser -d n8n -c "\d webhook_entity"