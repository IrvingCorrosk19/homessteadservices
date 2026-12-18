#!/bin/bash
set -euo pipefail
curl -sS -o /dev/null -w "lat:%{http_code}\n" https://homestead.lat/ || true
curl -sS -o /dev/null -w "login:%{http_code}\n" http://127.0.0.1:3091/admin/login || true
docker ps --filter name=homestead_web --format "{{.Names}} {{.Status}}"
docker exec homestead_web node <<'NODE'
const Database = require("better-sqlite3");
const db = new Database("/app/data/homestead.sqlite");
console.log("INTEGRITY=" + db.pragma("integrity_check", { simple: true }));
NODE
test -f /opt/apps/homestead/src/components/admin/AdminMobileNav.tsx
test -f /opt/apps/homestead/src/lib/request-status-visual.ts
echo VERIFY_OPS_UX_OK
