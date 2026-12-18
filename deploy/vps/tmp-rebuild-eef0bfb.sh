#!/bin/sh
set -eu
CAND=/opt/apps/homestead-candidate-eef0bfb
echo "dockerignore:"; cat -A "$CAND/.dockerignore" | sed -n '8,14p'
echo "affirm:"; grep -n clientAffirmsCancellation "$CAND/src/lib/concierge/agent-turn.ts" | head -2
echo "convid:"; grep -n conversationId "$CAND/src/lib/service-request-service.ts" | head -3
echo "dataimg:"; ls -l "$CAND/src/data/images.ts"
grep -qx '/data' "$CAND/.dockerignore" && echo GREP_DATA_OK || echo GREP_DATA_FAIL
# rebuild from existing extracted tree, no overlays
SHA=eef0bfbaa59e31c0e906eb0760e24e29d30392ff
STAMP=$(TZ=America/Panama date +%Y%m%d-%H%M%S)
OUT=/opt/backups/candidate-eef0bfb-build-$STAMP
mkdir -p "$OUT"
printf '%s\n' "$SHA" > "$CAND/DEPLOYED_SHA"
cd "$CAND/deploy/vps"
docker compose --project-name homestead-candidate-eef0bfb build homestead_web
IMG_ID=$(docker images --no-trunc --format '{{.ID}}' homestead-candidate-eef0bfb-homestead_web:latest | head -1)
docker tag homestead-candidate-eef0bfb-homestead_web:latest homestead-homestead_web:candidate-eef0bfb
docker tag homestead-candidate-eef0bfb-homestead_web:latest "homestead-homestead_web:candidate-eef0bfb-$STAMP"
echo CANDIDATE_IMAGE_ID=$IMG_ID | tee "$OUT/CANDIDATE_IMAGE_ID.txt"
echo CANDIDATE_TAG=homestead-homestead_web:candidate-eef0bfb-$STAMP | tee "$OUT/CANDIDATE_TAG.txt"
echo OVERLAYS=none | tee "$OUT/OVERLAYS.txt"
echo "$SHA" > "$OUT/SHA.txt"
# Isolated health
docker rm -f homestead_web_candidate_eef0bfb >/dev/null 2>&1 || true
docker run -d --name homestead_web_candidate_eef0bfb -p 127.0.0.1:3099:3000 -e NODE_ENV=production -e PORT=3000 -e HOSTNAME=0.0.0.0 -e AI_CONCIERGE_ENABLED=false -e DATA_DIR=/tmp/candidate-data homestead-homestead_web:candidate-eef0bfb
i=0; code=000
while [ "$i" -lt 40 ]; do
  i=$((i+1))
  code=$(curl -sS -m 3 -o /dev/null -w '%{http_code}' http://127.0.0.1:3099/api/health || echo 000)
  echo t=$i health=$code
  [ "$code" = "200" ] && break
  sleep 3
done
echo ISOLATED_HEALTH=$code | tee "$OUT/ISOLATED_HEALTH.txt"
docker logs homestead_web_candidate_eef0bfb --tail 40 > "$OUT/isolated-run.log" 2>&1 || true
docker rm -f homestead_web_candidate_eef0bfb >/dev/null 2>&1 || true
echo RUNNING_AFTER=$(docker inspect homestead_web --format '{{.Image}}')
echo OUT_DIR=$OUT
[ "$code" = "200" ] && echo BUILD_AND_HEALTH_OK || { echo HEALTH_FAIL; exit 1; }
