#!/bin/sh
# Isolated candidate image: parse offered slot → book → cancel appt only → request open.
# Notification webhooks → mock on host. Does NOT mutate prod homestead_web.
set -eu

IMG=homestead-homestead_web:candidate-eef0bfb
NAME=homestead_web_candidate_eef0bfb
DATA=/tmp/candidate-eef0bfb-data
OUT=/tmp/cand-eef0bfb-cancel-scopes
MOCK_PORT=8799

mkdir -p "$OUT"
rm -rf "$DATA"
mkdir -p "$DATA"
# Image runs as non-root `homestead`; allow writes on mounted DATA_DIR.
chmod 777 "$DATA"

docker rm -f "$NAME" 2>/dev/null || true
# Mock notify sink on host (no secrets logged)
MOCK_PORT="$MOCK_PORT" python3 - <<'PY' &
import os
from http.server import BaseHTTPRequestHandler, HTTPServer
port = int(os.environ["MOCK_PORT"])
class H(BaseHTTPRequestHandler):
    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        self.rfile.read(n)
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"ok")
    def log_message(self, *a):
        pass
HTTPServer(("127.0.0.1", port), H).serve_forever()
PY
MOCK_PID=$!
echo MOCK_PID=$MOCK_PID
sleep 1

OPENAI_API_KEY=$(docker exec homestead_web printenv OPENAI_API_KEY)
CONCIERGE_INTERNAL_SECRET=$(docker exec homestead_web printenv CONCIERGE_INTERNAL_SECRET)
OPENAI_TEXT_MODEL=$(docker exec homestead_web printenv OPENAI_TEXT_MODEL 2>/dev/null || echo gpt-4o-mini)

# Bridge host mock into container network namespace
docker run -d --name "$NAME" \
  --add-host=host.docker.internal:host-gateway \
  -p 127.0.0.1:3099:3000 \
  -v "$DATA:/tmp/candidate-data" \
  -e NODE_ENV=production \
  -e PORT=3000 \
  -e HOSTNAME=0.0.0.0 \
  -e DATA_DIR=/tmp/candidate-data \
  -e AI_CONCIERGE_ENABLED=true \
  -e AI_CONCIERGE_ENGINE=legacy \
  -e AI_CONCIERGE_N8N_MODE=remote \
  -e AI_CONCIERGE_AGENT_VERSION=v2 \
  -e AI_CONCIERGE_DRY_RUN=false \
  -e AI_CONCIERGE_CREATE_LEADS=true \
  -e AI_CONCIERGE_REAL_MODEL=true \
  -e AI_CONCIERGE_TURN_TIMEOUT_MS=90000 \
  -e AUTOMATION_DISPATCH_ENABLED=true \
  -e N8N_HOMESTEAD_WEBHOOK_URL="http://host.docker.internal:${MOCK_PORT}/homestead-service-request" \
  -e N8N_CONTROL_PUSH_WEBHOOK_URL="http://host.docker.internal:${MOCK_PORT}/homestead-control-push" \
  -e OPENAI_API_KEY="$OPENAI_API_KEY" \
  -e CONCIERGE_INTERNAL_SECRET="$CONCIERGE_INTERNAL_SECRET" \
  -e OPENAI_TEXT_MODEL="$OPENAI_TEXT_MODEL" \
  "$IMG"

code=000
for i in 1 2 3 4 5 6 7 8 9 10 12 15; do
  code=$(curl -sS -m 3 -o /dev/null -w '%{http_code}' http://127.0.0.1:3099/api/health || echo 000)
  echo "health_try=$i code=$code"
  [ "$code" = "200" ] && break
  sleep 2
done
if [ "$code" != "200" ]; then
  echo FATAL_HEALTH
  docker logs "$NAME" 2>&1 | tail -50
  kill "$MOCK_PID" 2>/dev/null || true
  exit 1
fi

docker cp /tmp/verify-api-cancel-scopes.mjs "$NAME:/tmp/verify-api-cancel-scopes.mjs"
docker exec "$NAME" mkdir -p /tmp/cand-out

# Run inside image: same Node deps as production artifact; loopback to its own :3000
set +e
docker exec -w /app \
  -e VERIFY_REQUIRE_FROM=/app/package.json \
  -e CONCIERGE_BASE_URL=http://127.0.0.1:3000 \
  -e DATA_DIR=/tmp/candidate-data \
  -e OUT_DIR=/tmp/cand-out \
  "$NAME" node /tmp/verify-api-cancel-scopes.mjs \
  > "$OUT/verify-api-cancel-scopes.log" 2>&1
RC=$?
set -e

docker cp "$NAME:/tmp/cand-out/verify-api-cancel-scopes.json" "$OUT/verify-api-cancel-scopes.json" 2>/dev/null || true
{
  echo "IMAGE_ID=$(docker image inspect "$IMG" --format '{{.Id}}')"
  echo "CONTAINER=$NAME"
  echo "ENGINE=legacy"
  echo "NOTIFY=mock:host.docker.internal:$MOCK_PORT"
  echo "HEALTH=$code"
  echo "VERIFY_EXIT=$RC"
} | tee "$OUT/IMAGE.txt"

tail -60 "$OUT/verify-api-cancel-scopes.log" || true
ls -la "$OUT"

# Keep artifacts; stop runtime
kill "$MOCK_PID" 2>/dev/null || true
docker rm -f "$NAME" >/dev/null 2>&1 || true
echo OUT=$OUT
exit "$RC"
