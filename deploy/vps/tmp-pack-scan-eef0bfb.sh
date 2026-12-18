#!/bin/sh
set -eu
IMG=sha256:535037c763c6372b9b120bb4a7c26734d681a550532ed22cff677082f8b231e7
OUT=/tmp/cand-eef0bfb-pack-scan
mkdir -p "$OUT"
{
  echo "IMG=$IMG"
  docker image inspect "$IMG" --format 'Id={{.Id}} Size={{.Size}} Created={{.Created}}'
  echo "===DATA==="
  docker run --rm --entrypoint sh "$IMG" -c 'find /app/data -type f 2>/dev/null | head -60; echo ---SQLITE---; find /app -name "*.sqlite*" 2>/dev/null | head; echo ---ENV---; ls -la /app/.env /app/.env.local 2>&1 | head; echo ---MARKERS---; test -f /app/src/lib/concierge/supervised-improvement.ts && echo SUPERVISED=yes; grep -n clientAffirmsCancellation /app/src/lib/concierge/agent-turn.ts | head -2; find /app -name "*service-request-service*" 2>/dev/null | head; echo ---INJECT---; find /app -name ".concierge-test-inject" 2>/dev/null | head; echo ---DOCS---; test -d /app/docs && echo docs=yes || echo docs=no; test -d /app/evidence && echo evidence=yes || echo evidence=no; ls /app/n8n 2>/dev/null | head'
} | tee "$OUT/packaging-scan.txt"
echo OUT=$OUT
