#!/usr/bin/env bash
set -eu
PW=$(docker exec homestead_web printenv ADMIN_PASSWORD)
LOGIN=$(curl -sS -X POST https://homestead.lat/api/admin/login -H "Content-Type: application/json" -H "X-Homestead-Client: control-mobile" -d "{\"password\":\"${PW}\"}")
SESSION=$(printf "%s" "$LOGIN" | python3 -c "import sys,json; j=json.load(sys.stdin); print(j.get(\"session\") or \"\")")
CSRF=$(printf "%s" "$LOGIN" | python3 -c "import sys,json; j=json.load(sys.stdin); print(j.get(\"csrf\") or \"\")")
REQ=HS-2026-000163
QID=HQ-2026-000004
SENT=$(curl -sS -X POST "https://homestead.lat/api/admin/service-requests/${REQ}/quotes" -H "Authorization: Bearer ${SESSION}" -H "X-CSRF-Token: ${CSRF}" -H "X-Homestead-Client: control-mobile" -H "Content-Type: application/json" -d "{\"action\":\"mark_sent\",\"quoteId\":\"${QID}\"}")
echo "$SENT"
Q=$(curl -sS "https://homestead.lat/api/admin/service-requests?queue=quotes_pending" -H "Authorization: Bearer ${SESSION}" -H "X-CSRF-Token: ${CSRF}" -H "X-Homestead-Client: control-mobile")
echo "$Q" | python3 -c "import sys,json; j=json.load(sys.stdin); ids=[(r.get(\"publicId\") or r.get(\"public_id\")) for r in (j.get(\"requests\") or j.get(\"items\") or [])]; print(json.dumps({\"queueOk\":j.get(\"ok\"),\"ids\":ids[:8],\"has163\":\"HS-2026-000163\" in ids}))"
