#!/bin/sh
set -eu
docker cp /tmp/hs-a06-push-e2e.js homestead_web:/app/hs-a06-push-e2e.js
echo "SUBJECT=$(docker exec homestead_web printenv CONTROL_PUSH_SUBJECT_ID)"
echo "PUSH_ENABLED=$(docker exec homestead_web printenv CONTROL_PUSH_ENABLED)"
docker exec homestead_web sh -c 'printenv N8N_CONTROL_PUSH_WEBHOOK_URL | sed -E "s#^[a-z]+://##; s#[?#].*##"'
docker exec homestead_web node -e '
const Database=require("better-sqlite3");
const db=new Database("/app/data/homestead.sqlite");
const sid=process.env.CONTROL_PUSH_SUBJECT_ID||"op:2";
const n=db.prepare("SELECT COUNT(*) AS n FROM control_push_devices WHERE subject_id=? AND revoked_at IS NULL").get(sid);
console.log("devices_"+sid+"="+n.n);
db.close();
'
echo "=== RUN E2E KEEP_OPEN=1 ==="
docker exec -e KEEP_OPEN=1 homestead_web node /app/hs-a06-push-e2e.js | tee /tmp/a06-push-e2e-report.json
