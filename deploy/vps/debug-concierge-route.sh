#!/bin/sh
set -eu
SECRET=$(docker exec homestead_web printenv CONCIERGE_INTERNAL_SECRET)
BASE=http://127.0.0.1:3091

# Minimal turn via chat then inspect SQLite + internal route
COOKIE=/tmp/hs-dbg-cookies.txt
rm -f "$COOKIE"
curl -sS -m 60 -c "$COOKIE" -b "$COOKIE" -H 'content-type: application/json' -H "origin: $BASE" \
  -X POST "$BASE/api/concierge/chat" --data '{"message":"Hola"}' | tee /tmp/hs-hola.json | python3 -c 'import sys,json;d=json.load(sys.stdin);print("hola_reply",d.get("reply"));print("turn",d.get("turnId"));print("engine",d.get("engine"))'
CID=$(python3 - <<'PY'
import http.cookiejar
cj=http.cookiejar.MozillaCookieJar('/tmp/hs-dbg-cookies.txt')
cj.load(ignore_discard=True, ignore_expires=True)
for c in cj:
  if c.name=='hs_cid':
    print(c.value); break
PY
)
echo "CID=$CID"
python3 - <<PY
import sqlite3, json
c=sqlite3.connect('/opt/apps/homestead/data/homestead.sqlite')
row=c.execute('SELECT state_json FROM concierge_conversations WHERE id=?', ('$CID',)).fetchone()
state=json.loads(row[0]) if row else {}
print('state_keys', sorted(state.keys())[:30])
print('contact', state.get('contactStatus'), 'phone', state.get('phone'), 'loc', state.get('location'))
print('service', state.get('primaryService') or state.get('service'), 'problem', (state.get('problem') or '')[:80])
print('facts', {k:state.get('facts',{}).get(k) for k in ['lastUserText','contactDeferred','turnAckFacts','lastAskBranch','lastAskedField']})
c.close()
PY

# Direct tool probes with a fresh conversation by creating via chat then calling route
TURN=$(python3 -c 'import json;print(json.load(open("/tmp/hs-hola.json")).get("turnId",""))')
echo "Probing route_decision with turn=$TURN"
curl -sS -m 30 -H "content-type: application/json" -H "x-homestead-internal-secret: $SECRET" \
  -X POST "$BASE/api/internal/concierge/route_decision" \
  --data "{\"conversationId\":\"$CID\",\"turnId\":\"$TURN\",\"text\":\"Hola\"}" | python3 -m json.tool | head -60

echo "--- packed phone probe ---"
curl -sS -m 60 -c /tmp/hs-dbg2.txt -b /tmp/hs-dbg2.txt -H 'content-type: application/json' -H "origin: $BASE" \
  -X POST "$BASE/api/concierge/chat" --data '{"message":"fuga plomeria lavamanos"}' >/tmp/p1.json
curl -sS -m 60 -c /tmp/hs-dbg2.txt -b /tmp/hs-dbg2.txt -H 'content-type: application/json' -H "origin: $BASE" \
  -X POST "$BASE/api/concierge/chat" --data '{"message":"Soy Ana Probe, telefono 65557702, estoy en Betania"}' | tee /tmp/p2.json | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d.get("reply"));print("lead",d.get("leadId"),"status",d.get("status"))'
CID2=$(python3 - <<'PY'
import http.cookiejar
cj=http.cookiejar.MozillaCookieJar('/tmp/hs-dbg2.txt')
cj.load(ignore_discard=True, ignore_expires=True)
for c in cj:
  if c.name=='hs_cid': print(c.value); break
PY
)
python3 - <<PY
import sqlite3, json
c=sqlite3.connect('/opt/apps/homestead/data/homestead.sqlite')
row=c.execute('SELECT state_json FROM concierge_conversations WHERE id=?', ('$CID2',)).fetchone()
state=json.loads(row[0]) if row else {}
print('contact', state.get('contactStatus'), state.get('phone'), state.get('location'), state.get('name'))
print('lead', state.get('activeLeadId'))
c.close()
PY
