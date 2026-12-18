/** Force bad aspect then verify block + reprocess recovery (isolated). */
import { applyControlIsolatedEnv } from "./control-isolated-env.mjs";
import sharp from "sharp";
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ev = join(root, "docs", "auditoria-homestead-app", "evidence", "a06-aspect-fix");
mkdirSync(ev, { recursive: true });
applyControlIsolatedEnv(root);

const { getHomesteadDb } = await import("../src/lib/service-requests.ts");
getHomesteadDb();
const { ingestControlPhotos, reprocessControlBrand } = await import("../src/lib/control-intake.ts");
const { listAssets, overwriteBrandedFeed } = await import("../src/lib/content-catalog.ts");
const { assessPublishImageViaService } = await import("../src/lib/control-service.ts").catch(() => ({
  assessPublishImageViaService: null,
}));
const { toControlJobCard, runControlJobAction } = await import("../src/lib/control-service.ts");

const tall = await sharp({
  create: { width: 1200, height: 1600, channels: 3, background: { r: 50, g: 50, b: 120 } },
})
  .jpeg()
  .toBuffer();

const r = await ingestControlPhotos({
  files: [{ filename: "fail-path.jpg", bytes: tall }],
  note: "fail-then-reprocess",
  actor: "phys-fail",
});
const id = r.items[0]?.publicId;
const good = toControlJobCard(id);
console.log("after_ingest", {
  id,
  ready: good?.publishImageReady,
  dims: `${good?.brandedWidth}x${good?.brandedHeight}`,
  phase: good?.processingPhase,
});

// Corrupt branded to mimic VPS bug
overwriteBrandedFeed(id, tall, 1200, 1600);
const bad = toControlJobCard(id);
console.log("after_corrupt", {
  ready: bad?.publishImageReady,
  issue: bad?.publishImageIssue,
  actions: bad?.actions ? undefined : null,
});
const actions = (await import("../src/lib/control-service.ts")).availableControlActions(bad);
console.log("actions_when_bad", actions);

const blocked = await runControlJobAction({
  publicId: id,
  action: "approve",
  actor: "phys-fail",
  version: bad.version,
  idempotencyKey: `block-${id}`,
});
console.log("approve_blocked", blocked);

const fixed = await reprocessControlBrand(id);
const after = toControlJobCard(id);
console.log("after_reprocess", {
  fixed,
  ready: after?.publishImageReady,
  dims: `${after?.brandedWidth}x${after?.brandedHeight}`,
  approvedVersion: after?.approvedVersion,
  phase: after?.processingPhase,
  actions: (await import("../src/lib/control-service.ts")).availableControlActions(after),
});

writeFileSync(
  join(ev, "fail-reprocess.json"),
  JSON.stringify({ id, blocked, fixed, after: { ready: after?.publishImageReady, dims: [after?.brandedWidth, after?.brandedHeight] } }, null, 2),
);
