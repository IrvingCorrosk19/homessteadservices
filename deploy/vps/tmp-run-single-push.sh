#!/usr/bin/env bash
set -eu
HASH=$(tr -d '\r\n' </tmp/device-hash.txt)
PHASE="${1:-full}"
KEEP_OPEN="${2:-1}"
docker exec -e DEVICE_TOKEN_HASH="$HASH" -e PHASE="$PHASE" -e KEEP_OPEN="$KEEP_OPEN" \
  -w /app homestead_web node /app/hs-a06-push-single-device.js
