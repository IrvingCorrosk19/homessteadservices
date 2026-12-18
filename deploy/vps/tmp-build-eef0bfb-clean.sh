#!/bin/sh
set -eu
ARCHIVE=/tmp/homestead-git-archive-eef0bfb.tar
SHA=eef0bfbaa59e31c0e906eb0760e24e29d30392ff
STAMP=$(TZ=America/Panama date +%Y%m%d-%H%M%S)
CAND=/opt/apps/homestead-candidate-eef0bfb
OUT=/opt/backups/candidate-eef0bfb-build-$STAMP
mkdir -p "$OUT"
{
  echo BUILD_START at=$(TZ=America/Panama date -Iseconds)
  echo FUNCTIONAL_SHA=$SHA
  echo OVERLAYS=none
  echo RUNNING_BEFORE=$(docker inspect homestead_web --format '{{.Image}}')
  rm -rf "$CAND"
  mkdir -p "$CAND"
  tar -xf "$ARCHIVE" -C "$CAND"
  test -f "$CAND/src/lib/concierge/supervised-improvement.ts"
  test -f "$CAND/src/data/images.ts"
  grep -q 'clientAffirmsCancellation' "$CAND/src/lib/concierge/agent-turn.ts"
  grep -q 'conversationId' "$CAND/src/lib/service-request-service.ts"
  grep -qx '/data' "$CAND/.dockerignore"
  printf '%s\n' "$SHA" > "$CAND/DEPLOYED_SHA"
  find "$CAND" \( -iname '.env' -o -iname '.env.local' -o -name '.concierge-test-inject' -o -name '*.sqlite' \) | head && echo SANITIZE_FAIL || echo SANITIZE_OK
  cd "$CAND/deploy/vps"
  docker compose --project-name homestead-candidate-eef0bfb build homestead_web
  IMG_ID=$(docker images --no-trunc --format '{{.ID}}' homestead-candidate-eef0bfb-homestead_web:latest | head -1)
  docker tag homestead-candidate-eef0bfb-homestead_web:latest homestead-homestead_web:candidate-eef0bfb
  docker tag homestead-candidate-eef0bfb-homestead_web:latest "homestead-homestead_web:candidate-eef0bfb-$STAMP"
  echo CANDIDATE_IMAGE_ID=$IMG_ID
  echo CANDIDATE_TAG=homestead-homestead_web:candidate-eef0bfb
  echo CANDIDATE_TAG_STAMPED=homestead-homestead_web:candidate-eef0bfb-$STAMP
  printf '%s\n' "$IMG_ID" > "$OUT/CANDIDATE_IMAGE_ID.txt"
  printf '%s\n' "homestead-homestead_web:candidate-eef0bfb-$STAMP" > "$OUT/CANDIDATE_TAG.txt"
  printf '%s\n' "$SHA" > "$OUT/SHA.txt"
  echo OVERLAYS=none > "$OUT/OVERLAYS.txt"
  # Isolated health: run on 127.0.0.1:3099 without touching prod data
  docker rm -f homestead_web_candidate_eef0bfb >/dev/null 2>&1 || true
  docker run -d --name homestead_web_candidate_eef0bfb \
    -p 127.0.0.1:3099:3000 \
    -e NODE_ENV=production \
    -e PORT=3000 \
    -e HOSTNAME=0.0.0.0 \
    -e AI_CONCIERGE_ENABLED=false \
    -e DATA_DIR=/tmp/candidate-data \
    homestead-homestead_web:candidate-eef0bfb
  i=0
  code=000
  while [ "$i" -lt 40 ]; do
    i=$((i+1))
    code=$(curl -sS -m 3 -o /dev/null -w '%{http_code}' http://127.0.0.1:3099/api/health || echo 000)
    echo t=$i health=$code
    [ "$code" = "200" ] && break
    sleep 3
  done
  echo ISOLATED_HEALTH=$code
  docker logs homestead_web_candidate_eef0bfb --tail 30 > "$OUT/isolated-run.log" 2>&1 || true
  docker rm -f homestead_web_candidate_eef0bfb >/dev/null 2>&1 || true
  echo RUNNING_AFTER=$(docker inspect homestead_web --format '{{.Image}}')
  echo BUILD_STAMP=$STAMP
  echo OUT_DIR=$OUT
  [ "$code" = "200" ] && echo BUILD_AND_HEALTH_OK || echo HEALTH_FAIL
} 2>&1 | tee "$OUT/build.log"


