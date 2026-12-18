#!/bin/sh
set -e
echo "=== control-intake in container ==="
docker exec homestead_web ls /app/src/lib/control-intake.ts 2>/dev/null || echo MISSING_IN_IMAGE
docker exec homestead_web sh -c 'grep -n "enhanceDeterministic\|brandedSocialSet\|validatePublishImage\|applyHomesteadWatermark" /app/src/lib/control-intake.ts 2>/dev/null | head -30'
echo "=== file sizes/hashes HC-059 ==="
docker exec homestead_web node <<'NODE'
const fs = require("fs");
const crypto = require("crypto");
const orig = "/app/data/content/2026/10/HC-2026-000059/originals/original-001.jpg";
const brand = "/app/data/content/2026/10/HC-2026-000059/branded/branded-v1-001-feed.jpg";
for (const p of [orig, brand]) {
  const b = fs.readFileSync(p);
  const h = crypto.createHash("sha256").update(b).digest("hex").slice(0, 16);
  console.log(p.split("/").slice(-2).join("/"), "bytes="+b.length, "sha16="+h);
}
NODE
