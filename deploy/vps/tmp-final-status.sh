#!/bin/sh
set -eu
echo "ENGINE=$(docker exec homestead_web printenv AI_CONCIERGE_ENGINE)"
echo "MODE=$(docker exec homestead_web printenv AI_CONCIERGE_N8N_MODE)"
docker exec homestead_web sh -c 'v=$(printenv N8N_CONCIERGE_TURN_WEBHOOK_URL); echo WEBHOOK=$( [ -n "$v" ] && echo SET || echo MISSING )'
docker exec homestead_web sh -c 'v=$(printenv CONCIERGE_INTERNAL_SECRET); echo SECRET=$( [ -n "$v" ] && echo SET || echo MISSING )'
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "SELECT 'WF|'||id||'|active='||active FROM workflow_entity WHERE name ILIKE '%Concierge Turn%';"
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "SELECT 'VAR|'||key||'|PRESENT' FROM variables WHERE key='HOMESTEAD_INTERNAL_BASE';"
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "SELECT 'CRED|'||id||'|'||type FROM credentials_entity WHERE name='Homestead Concierge Internal';"
set +e
UNAUTH=$(docker exec homestead_web wget -S -O /dev/null --timeout=8 --header='Content-Type: application/json' --post-data='{}' http://n8n:5678/webhook/homestead-concierge-turn 2>&1 | awk '/HTTP\//{print $2; exit}')
set -e
echo "UNAUTH_HTTP=$UNAUTH"
curl -sS -m 15 -o /dev/null -w "health:%{http_code}\n" http://127.0.0.1:3091/api/health
curl -sS -m 15 -o /dev/null -w "public:%{http_code}\n" https://homestead.lat/api/health
crontab -l 2>/dev/null | grep -F homestead-production-backup >/dev/null && echo CRON=OK || echo CRON=MISSING
rm -f /tmp/hs-concierge.secret /tmp/hs-concierge-cred.json /tmp/hs-wf-fix.json /tmp/hs-concierge-wf-ready.json 2>/dev/null || true
echo FINAL_OK