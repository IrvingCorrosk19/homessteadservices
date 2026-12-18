#!/bin/bash
set -euo pipefail
tar -xzf /tmp/homestead-deploy.tar.gz -C /opt/apps/homestead
rm -f /tmp/homestead-deploy.tar.gz
test -f /opt/apps/homestead/src/lib/telegram-operators.ts
test -f /opt/apps/homestead/src/app/admin/configuracion/operadores/page.tsx
cd /opt/apps/homestead/deploy/vps
export NEXT_PUBLIC_SITE_URL=https://homestead.lat
docker compose --project-name homestead build homestead_web
docker compose --project-name homestead up -d homestead_web
sleep 6
curl -sS -o /dev/null -w "loopback:%{http_code}\n" http://127.0.0.1:3091/ || true
curl -sS -o /dev/null -w "homestead.lat:%{http_code}\n" -H "Host: homestead.lat" http://127.0.0.1/ || true
curl -sS -o /dev/null -w "n8n:%{http_code}\n" https://n8n.autonomousflow.lat/healthz || curl -sS -o /dev/null -w "n8n_alt:%{http_code}\n" http://127.0.0.1:5678/healthz || true
docker exec homestead_web node -e 'const Database=require("better-sqlite3"); const db=new Database("/app/data/homestead.sqlite"); console.log("INTEGRITY="+db.pragma("integrity_check",{simple:true})); const cols=db.prepare("SELECT name FROM sqlite_master WHERE type=? AND name=?").get("table","telegram_operators"); console.log("TABLE="+!!cols); if(cols){ const c=db.prepare("SELECT role,is_active,count(*) as n FROM telegram_operators GROUP BY role,is_active").all(); console.log(JSON.stringify(c)); }'
docker ps --filter name=homestead_web --format "{{.Names}} {{.Status}}"
echo DEPLOY_OK
