#!/usr/bin/env bash
set -eu
PW=$(docker exec homestead_web printenv ADMIN_PASSWORD)
LOGIN=$(curl -sS -X POST https://homestead.lat/api/admin/login \
  -H "Content-Type: application/json" \
  -H "X-Homestead-Client: control-mobile" \
  -d "{\"password\":\"${PW}\"}")
SESSION=$(printf '%s' "$LOGIN" | python3 -c "import sys,json; j=json.load(sys.stdin); print(j.get('session') or '')")
CSRF=$(printf '%s' "$LOGIN" | python3 -c "import sys,json; j=json.load(sys.stdin); print(j.get('csrf') or '')")
if [ -z "$SESSION" ]; then
  echo '{"ok":false,"step":"login"}'
  exit 1
fi

REQ=$(docker exec homestead_web node -e "const Database=require('better-sqlite3');const db=new Database('/app/data/homestead.sqlite');const row=db.prepare(\"SELECT public_id FROM service_requests WHERE status='NEW' AND is_test=0 ORDER BY created_at DESC LIMIT 1\").get();console.log(row?row.public_id:'');")
if [ -z "$REQ" ]; then
  echo '{"ok":false,"step":"no_request"}'
  exit 1
fi

H=(-H "Authorization: Bearer ${SESSION}" -H "X-CSRF-Token: ${CSRF}" -H "X-Homestead-Client: control-mobile" -H "Content-Type: application/json")

DETAIL=$(curl -sS "https://homestead.lat/api/admin/service-requests/${REQ}" "${H[@]}")
echo "$DETAIL" > /tmp/cc-detail.json
CONTACT=$(curl -sS -X POST "https://homestead.lat/api/admin/service-requests/${REQ}/commercial" "${H[@]}" \
  -d "{\"action\":\"record_contact\",\"channel\":\"WHATSAPP\",\"result\":\"REACHED\",\"note\":\"API journey synthetic\",\"idempotencyKey\":\"api-j-$(date +%s)\"}")
echo "$CONTACT" > /tmp/cc-contact.json
IDEM="api-j-dup-fixed-$$"
curl -sS -X POST "https://homestead.lat/api/admin/service-requests/${REQ}/commercial" "${H[@]}" \
  -d "{\"action\":\"record_contact\",\"channel\":\"WHATSAPP\",\"result\":\"REACHED\",\"note\":\"dup\",\"idempotencyKey\":\"${IDEM}\"}" > /tmp/cc-c1.json
curl -sS -X POST "https://homestead.lat/api/admin/service-requests/${REQ}/commercial" "${H[@]}" \
  -d "{\"action\":\"record_contact\",\"channel\":\"WHATSAPP\",\"result\":\"REACHED\",\"note\":\"dup\",\"idempotencyKey\":\"${IDEM}\"}" > /tmp/cc-c2.json
QUOTE=$(curl -sS -X POST "https://homestead.lat/api/admin/service-requests/${REQ}/quotes" "${H[@]}" \
  -d '{"action":"save_draft","items":[{"description":"Evaluacion sintetica","quantity":1,"unitPrice":45},{"description":"Material prueba","quantity":2,"unitPrice":10}],"discount":5,"taxRate":null,"scopeText":"Solo diagnostico","exclusionsText":"No incluye piezas"}')
echo "$QUOTE" > /tmp/cc-quote.json
curl -sS "https://homestead.lat/api/admin/service-requests?queue=new_uncontacted" "${H[@]}" > /tmp/cc-queue.json
curl -sS "https://homestead.lat/api/admin/commercial/summary" "${H[@]}" > /tmp/cc-funnel.json

python3 - <<'PY'
import json
detail=json.load(open("/tmp/cc-detail.json"))
contact=json.load(open("/tmp/cc-contact.json"))
c1=json.load(open("/tmp/cc-c1.json"))
c2=json.load(open("/tmp/cc-c2.json"))
quote=json.load(open("/tmp/cc-quote.json"))
funnel=json.load(open("/tmp/cc-funnel.json"))
queue=json.load(open("/tmp/cc-queue.json"))
q=quote.get("quote") or {}
total=q.get("total")
out={
  "ok": bool(contact.get("ok") and quote.get("ok") and funnel.get("ok")),
  "requestId": (detail.get("request") or {}).get("publicId"),
  "detailHasCommercial": bool((detail.get("request") or {}).get("commercial")),
  "contactOk": bool(contact.get("ok")),
  "idempotentDup": bool(c2.get("already")),
  "quoteId": q.get("quoteId"),
  "quoteTotal": total,
  "expectedTotal": 60.0,
  "totalMatches": abs(float(total)-60.0)<0.001 if total is not None else False,
  "queueOk": bool(queue.get("ok")),
  "funnel": funnel.get("funnel"),
}
print(json.dumps(out, indent=2))
PY
