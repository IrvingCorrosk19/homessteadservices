#!/bin/sh
set -eu
echo "=== processes ==="
ps aux | grep -E 'docker|compose|build' | grep -v grep | head -20 || true
echo "=== cand tree ==="
ls -la /opt/apps/homestead-candidate-eef0bfb 2>&1 | head -15 || true
test -f /opt/apps/homestead-candidate-eef0bfb/src/lib/concierge/supervised-improvement.ts && echo SUPERVISED=yes || echo SUPERVISED=no
echo "=== build log size ==="
wc -l /opt/backups/candidate-eef0bfb-build-20261017-220131/build.log 2>/dev/null || true
cat /opt/backups/candidate-eef0bfb-build-20261017-220131/build.log 2>/dev/null || true
echo "=== docker images candidate ==="
docker images | grep -E 'eef0bfb|candidate' | head -20 || true
