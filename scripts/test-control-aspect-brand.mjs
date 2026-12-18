import { rmSync } from "node:fs";
import { join } from "node:path";
import { applyControlIsolatedEnv } from "./control-isolated-env.mjs";

const root = process.cwd();
rmSync(join(root, "data", "control-test"), { recursive: true, force: true });
applyControlIsolatedEnv(root, "test");

const sharp = (await import("sharp")).default;
const { getHomesteadDb } = await import("../src/lib/service-requests.ts");
getHomesteadDb();
const { ingestControlPhotos } = await import("../src/lib/control-intake.ts");
const { listAssets, readAssetBytes } = await import("../src/lib/content-catalog.ts");
const { validatePublishImage } = await import("../src/lib/content-media-url.ts");
const { reprocessControlBrand } = await import("../src/lib/control-intake.ts");

const tall = await sharp({
  create: { width: 1200, height: 1600, channels: 3, background: { r: 80, g: 40, b: 20 } },
})
  .jpeg()
  .toBuffer();

const r = await ingestControlPhotos({
  files: [{ filename: "tall.jpg", bytes: tall }],
  note: "aspect-fix",
  actor: "test",
});
const id = r.items[0]?.publicId;
const branded = listAssets(id, "BRANDED").at(-1);
const bytes = branded ? readAssetBytes(branded) : null;
const v = bytes
  ? validatePublishImage({
      bytes,
      mime: "image/jpeg",
      width: branded.width,
      height: branded.height,
    })
  : { ok: false, cause: "missing" };

console.log(
  JSON.stringify(
    {
      ingestOk: r.ok,
      id,
      item: r.items[0],
      branded: branded ? { w: branded.width, h: branded.height, ratio: branded.width / branded.height } : null,
      valid: v.ok,
      cause: "cause" in v ? v.cause : null,
    },
    null,
    2,
  ),
);

// Simulate old bad brand then reprocess
if (id && branded) {
  // overwrite with tall uncropped to mimic prod bug
  const { overwriteBrandedFeed } = await import("../src/lib/content-catalog.ts");
  overwriteBrandedFeed(id, tall, 1200, 1600);
  const bad = listAssets(id, "BRANDED").at(-1);
  const before = bad ? bad.width / bad.height : 0;
  const fixed = await reprocessControlBrand(id);
  const after = listAssets(id, "BRANDED").at(-1);
  console.log(
    JSON.stringify(
      {
        reprocess: fixed,
        beforeRatio: before,
        after: after ? { w: after.width, h: after.height, ratio: after.width / after.height } : null,
      },
      null,
      2,
    ),
  );
}
