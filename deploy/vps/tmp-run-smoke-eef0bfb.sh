#!/bin/sh
set -eu
OUT=/tmp/smoke-eef0bfb
STAMP=$(TZ=America/Panama date +%Y%m%d-%H%M%S)
mkdir -p "$OUT"
docker cp /tmp/smoke-eef0bfb-prod.mjs homestead_web:/tmp/smoke-eef0bfb-prod.mjs
docker exec homestead_web mkdir -p /tmp/smoke-eef0bfb
set +e
docker exec -w /app \
  -e VERIFY_REQUIRE_FROM=/app/package.json \
  -e CONCIERGE_BASE_URL=http://127.0.0.1:3000 \
  -e DATA_DIR=/app/data \
  -e OUT_DIR=/tmp/smoke-eef0bfb \
  -e SMOKE_STAMP="$STAMP" \
  homestead_web node /tmp/smoke-eef0bfb-prod.mjs \
  > "$OUT/smoke.log" 2>&1
RC=$?
set -e
docker cp homestead_web:/tmp/smoke-eef0bfb/smoke-eef0bfb.json "$OUT/smoke-eef0bfb.json" 2>/dev/null || true
echo "SMOKE_EXIT=$RC STAMP=$STAMP" | tee "$OUT/RESULT.txt"
tail -50 "$OUT/smoke.log"
# Confirm is_test and no open appts for smoke lead
LEAD=$(python3 - <<'PY'
import json
try:
  d=json.load(open("/tmp/smoke-eef0bfb/smoke-eef0bfb.json"))
  print(d.get("leadId",""))
except Exception:
  print("")
PY
)
if [ -n "$LEAD" ]; then
  docker exec -w /app homestead_web node -e '
const Database=require("better-sqlite3");
const db=new Database("/app/data/homestead.sqlite",{readonly:true});
const lead=process.argv[1];
const sr=db.prepare("SELECT public_id,is_test,status,conversation_id FROM service_requests WHERE public_id=?").get(lead);
const open=db.prepare("SELECT appointment_id,status FROM revenue_appointments WHERE lead_id=? AND status NOT IN (\"CANCELLED\",\"NO_SHOW\")").all(lead);
console.log(JSON.stringify({sr,open}));
' "$LEAD" | tee "$OUT/cleanup-check.json"
fi
echo OUT=$OUT
exit "$RC"
