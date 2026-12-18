#!/bin/sh
set -e
echo "=== CONTAINER ==="
docker ps --filter name=homestead_web --format '{{.ID}} {{.Image}} {{.Status}}'
echo "=== LAYOUT ==="
docker exec homestead_web sh -c 'ls -la /app | head -40; ls /app/.next 2>/dev/null | head; find /app -name "control-intake*" 2>/dev/null | head -20; find /opt -name "control-intake*" 2>/dev/null | head -10'
echo "=== HOST SOURCE ==="
ls -la /opt/apps/homestead/src/lib/control-intake.ts 2>/dev/null || ls /opt/apps/homestead/ 2>/dev/null | head
grep -n "brandedSocialSet\|enhanceAndWatermark\|brandControlJob\|validatePublishImage" /opt/apps/homestead/src/lib/control-intake.ts 2>/dev/null | head -40
echo "=== DEPLOY MARKER ==="
cat /opt/apps/homestead/.deploy-commit 2>/dev/null || cat /opt/backups/homestead-pre-control-*/COMMIT 2>/dev/null | head -5
ls -dt /opt/backups/homestead-* 2>/dev/null | head -5
echo "=== HC-059 via node ==="
docker exec homestead_web node -e '
const Database=require("better-sqlite3");
const db=new Database("/app/data/homestead.sqlite");
const j=db.prepare("SELECT public_id,status,last_error,approved_version FROM content_jobs WHERE public_id=?").get("HC-2026-000059");
console.log("job",j);
const pubs=db.prepare("SELECT platform,status,attempt,error,external_post_id FROM content_publications WHERE public_id=?").all("HC-2026-000059");
console.log("pubs",pubs.map(p=>({platform:p.platform,status:p.status,attempt:p.attempt,error:p.error,hasExternal:!!p.external_post_id})));
const assets=db.prepare("SELECT id,asset_type,width,height,stored_filename FROM content_assets WHERE public_id=? ORDER BY id").all("HC-2026-000059");
console.log("assets",assets);
'
