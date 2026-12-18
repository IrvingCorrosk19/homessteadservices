#!/bin/sh
set -e
echo "=== DEPLOYED CODE ==="
grep -n "brandedSocialSet\|reprocessControlBrand\|enhanceDeterministic\|validatePublishImage" /opt/apps/homestead/src/lib/control-intake.ts | head -30
echo "DEPLOYED_SHA=$(cat /opt/apps/homestead/DEPLOYED_SHA)"
echo "=== ENV PRESERVED (keys only) ==="
docker exec homestead_web sh -c 'printenv | sed -n "s/=.*//p" | grep -E "META_|FACEBOOK_|INSTAGRAM_|CONTENT_|TELEGRAM_|ADMIN_|N8N_|SMTP_|OPENAI_" | sort'
echo "=== ROLLBACK READY ==="
docker images --format '{{.Repository}}:{{.Tag}}' | grep pre-control-20261003-084459
ls -la /opt/backups/homestead-pre-control-20261003-084459/manifest.json
cat /opt/backups/homestead-pre-control-20261003-084459/manifest.json
