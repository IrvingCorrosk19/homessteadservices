#!/bin/sh
set -eu
COOKIE_JAR=/tmp/hs-cancel.txt
rm -f "$COOKIE_JAR"
BASE=http://127.0.0.1:3091

say() {
  msg=$1
  resp=$(curl -sS -m 60 -c "$COOKIE_JAR" -b "$COOKIE_JAR" \
    -H 'content-type: application/json' \
    -H "origin: $BASE" \
    -X POST "$BASE/api/concierge/chat" \
    --data-binary "{\"message\":$(python3 -c "import json,sys; print(json.dumps(sys.argv[1]))" "$msg")}")
  echo "U: $msg"
  echo "$resp" | python3 -c 'import sys,json; raw=sys.stdin.read(); raw="".join(ch if (ord(ch)>=32 or ch in "\n\t") else " " for ch in raw); d=json.loads(raw); print("A:", (d.get("reply") or "")[:240]); print("meta:", d.get("status"), d.get("leadId"), d.get("n8nExecutionId"))'
  echo "---"
}

echo "=== smoke create ==="
sh /opt/apps/homestead/deploy/vps/smoke-concierge-vps-chat.sh || true

echo "=== cancel path ==="
say "Hola"
say "Fuga debajo del lavamanos"
say "Soy Cancel Vps, teléfono 65556611, estoy en Betania"
say "quiero ver horarios disponibles"
say "el primero"
say "cancela la cita"
say "sí"
echo "CANCEL_PATH_DONE"
