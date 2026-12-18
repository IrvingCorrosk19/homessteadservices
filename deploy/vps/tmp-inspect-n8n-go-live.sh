#!/bin/sh
set -eu
echo "=== variables schema ==="
docker exec n8n_postgres psql -U n8nuser -d n8n -c "\d variables"
echo "=== credentials schema ==="
docker exec n8n_postgres psql -U n8nuser -d n8n -c "\d credentials_entity"
echo "=== networks homestead ==="
docker inspect homestead_web --format '{{json .NetworkSettings.Networks}}' | python3 -c 'import sys,json; d=json.load(sys.stdin); print("\n".join(d.keys()))'
echo "=== networks n8n ==="
docker inspect n8n_n8n --format '{{json .NetworkSettings.Networks}}' | python3 -c 'import sys,json; d=json.load(sys.stdin); print("\n".join(d.keys()))'
echo "=== control push hostpath ==="
grep -E '^N8N_CONTROL_PUSH_WEBHOOK_URL=' /opt/apps/homestead/deploy/vps/.env | sed -E 's#^[^=]+=##; s#^[a-z]+://##; s#[?#].*##'
echo "=== name resolution ==="
docker exec homestead_web sh -c 'wget -qO- --timeout=3 http://n8n:5678/healthz >/dev/null && echo OK_n8n || echo FAIL_n8n'
docker exec homestead_web sh -c 'wget -qO- --timeout=3 http://n8n_n8n:5678/healthz >/dev/null && echo OK_n8n_n8n || echo FAIL_n8n_n8n'
docker exec n8n_n8n sh -c 'wget -qO- --timeout=3 http://homestead_web:3000/api/health >/dev/null && echo OK_hs || echo FAIL_hs'
echo "=== shared_workflow cols ==="
docker exec n8n_postgres psql -U n8nuser -d n8n -c "\d shared_workflow" 2>/dev/null || echo no_shared_workflow
