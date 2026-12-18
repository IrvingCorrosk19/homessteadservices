#!/bin/sh
set -eu
LATEST=$(ls -dt /opt/backups/candidate-eef0bfb-build-* 2>/dev/null | head -1 || true)
echo "LATEST=$LATEST"
if [ -n "$LATEST" ]; then
  tail -50 "$LATEST/build.log" || true
  echo ---
  cat "$LATEST/CANDIDATE_IMAGE_ID.txt" 2>/dev/null || true
  cat "$LATEST/CANDIDATE_TAG.txt" 2>/dev/null || true
  cat "$LATEST/OVERLAYS.txt" 2>/dev/null || true
  cat "$LATEST/SHA.txt" 2>/dev/null || true
fi
docker images --format '{{.Repository}}:{{.Tag}} {{.ID}} {{.CreatedSince}}' | grep candidate-eef0bfb | head || true
docker inspect homestead_web --format 'prod={{.Image}}'
