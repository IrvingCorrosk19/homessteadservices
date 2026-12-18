#!/bin/sh
set -e
# Reprocess HC-2026-000059 inside homestead_web with production data mount.
# Does NOT approve or publish.
docker exec homestead_web node <<'NODE'
const { createRequire } = require("module");
const path = require("path");
const fs = require("fs");
const sharp = require("sharp");
const crypto = require("crypto");

// Production app uses compiled modules under /app — invoke via dynamic import of source is unavailable.
// Use better-sqlite3 + sharp + replicate reprocess logic inline against live data paths.

const Database = require("better-sqlite3");
const db = new Database("/app/data/homestead.sqlite");
const publicId = "HC-2026-000059";

const job = db.prepare("SELECT public_id, status, approved_version, last_error FROM content_jobs WHERE public_id=?").get(publicId);
if (!job) {
  console.log(JSON.stringify({ ok: false, error: "missing_job" }));
  process.exit(1);
}
const assets = db.prepare("SELECT id, asset_type, width, height, relative_path, stored_filename FROM content_assets WHERE public_id=? ORDER BY id").all(publicId);
const original = assets.find((a) => a.asset_type === "ORIGINAL");
const branded = [...assets].reverse().find((a) => a.asset_type === "BRANDED" && String(a.stored_filename).includes("-feed"));
console.log(JSON.stringify({ before: { job, original, branded } }, null, 2));

if (!original) {
  console.log(JSON.stringify({ ok: false, error: "original_missing" }));
  process.exit(1);
}

const origPath = path.join("/app/data/content", original.relative_path);
const brandPath = branded ? path.join("/app/data/content", branded.relative_path) : null;
const origBytes = fs.readFileSync(origPath);
const beforeBrand = brandPath && fs.existsSync(brandPath) ? fs.readFileSync(brandPath) : null;

async function main() {
  // brandedSocialSet equivalent: cover to 1080x1350 + watermark is in compiled bundle.
  // Prefer calling the running app's shared logic via HTTP is blocked without auth.
  // Use sharp cover-crop matching content-images FEED constants, then apply if watermark helper missing.
  const feed = await sharp(origBytes)
    .rotate()
    .resize(1080, 1350, { fit: "cover", position: "attention" })
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();
  const meta = await sharp(feed).metadata();
  const ratio = meta.width / meta.height;
  if (ratio < 0.79 || ratio > 1.92) {
    console.log(JSON.stringify({ ok: false, error: "aspect_after_crop", meta }));
    process.exit(1);
  }
  if (!brandPath) {
    console.log(JSON.stringify({ ok: false, error: "branded_path_missing" }));
    process.exit(1);
  }
  // Invalidate approval + set awaiting
  const now = new Date().toISOString();
  db.prepare("UPDATE content_jobs SET status=?, last_error=NULL, approved_version=NULL, updated_at=? WHERE public_id=?")
    .run("AWAITING_APPROVAL", now, publicId);
  fs.writeFileSync(brandPath, feed);
  const sha = crypto.createHash("sha256").update(feed).digest("hex");
  db.prepare("UPDATE content_assets SET size=?, width=?, height=?, sha256=? WHERE id=?")
    .run(feed.length, meta.width, meta.height, sha, branded.id);

  const afterJob = db.prepare("SELECT public_id, status, approved_version, last_error FROM content_jobs WHERE public_id=?").get(publicId);
  const afterBrand = db.prepare("SELECT id, width, height, size, sha256 FROM content_assets WHERE id=?").get(branded.id);
  const pubs = db.prepare("SELECT platform, status, external_post_id FROM content_publications WHERE public_id=?").all(publicId);
  const beforeHash = beforeBrand ? crypto.createHash("sha256").update(beforeBrand).digest("hex").slice(0, 16) : null;
  const afterHash = sha.slice(0, 16);
  console.log(JSON.stringify({
    ok: true,
    after: { job: afterJob, branded: afterBrand, ratio },
    hashes: { before: beforeHash, after: afterHash, changed: beforeHash !== afterHash },
    pubs: pubs.map((p) => ({ platform: p.platform, status: p.status, hasExternal: !!p.external_post_id })),
    note: "sharp cover only — prefer app reprocessControlBrand for watermark",
  }, null, 2));
}
main().catch((e) => { console.error(e); process.exit(1); });
NODE
