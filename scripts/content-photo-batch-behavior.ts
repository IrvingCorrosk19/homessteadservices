/**
 * Independent proposal per Telegram photo / album. No live Graph publish.
 */
import { mkdtempSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const dataDir = mkdtempSync(join(tmpdir(), "hs-photos-"));
mkdirSync(join(dataDir, "content"), { recursive: true });
process.env.DATA_DIR = dataDir;
process.env.CONTENT_DRY_RUN = "true";
process.env.CONTENT_MODE = "ASSISTED";
process.env.CONTENT_STUDIO_ENABLED = "true";
process.env.CONTENT_PUBLISH_ENABLED = "false";
process.env.OPENAI_API_KEY = "";
process.env.AUTOMATION_DISPATCH_ENABLED = "false";
process.env.TELEGRAM_BOT_TOKEN = "";
process.chdir(root);

let failed = 0;
function ok(name: string, value: boolean) {
  if (!value) {
    failed += 1;
    console.error("FAIL", name);
  } else console.log("PASS", name);
}

function jpeg(tag: number) {
  const bytes = Buffer.alloc(48, 0);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  bytes[3] = 0xe0;
  bytes[10] = tag;
  bytes[20] = tag + 3;
  return bytes;
}

async function main() {
  const { getHomesteadDb } = await import("../src/lib/service-requests");
  getHomesteadDb();
  const {
    bufferIncomingPhoto,
    flushPhotoGroup,
    approvePhotoBatch,
    carouselSuggestionOnly,
    CAROUSEL_UNSUPPORTED,
    splitMultiOriginalJob,
    getPhotoBatch,
    snapshotBatchVersions,
  } = await import("../src/lib/content-photo-batch");
  const {
    createContentJob,
    storeOriginal,
    getJobByPublicId,
    listAssets,
    saveVersion,
    updateJob,
    originalCount,
  } = await import("../src/lib/content-catalog");

  const group = "album-test-1";
  const chatId = "chat-album";
  const publicIds: string[] = [];
  for (let i = 1; i <= 6; i += 1) {
    const buffered = bufferIncomingPhoto({
      chatId,
      userId: "user-1",
      updateId: 8000 + i,
      messageId: i,
      mediaGroupId: group,
      telegramFileId: `file-album-${i}`,
      caption: i === 1 ? "Trabajo de mantenimiento. Sin precios." : "",
      bytes: jpeg(i),
      mime: "image/jpeg",
      ext: "jpg",
    });
    ok(`buffer photo ${i}`, buffered.ok && buffered.buffered && !buffered.duplicate);
  }
  const retry = bufferIncomingPhoto({
    chatId,
    userId: "user-1",
    updateId: 9001,
    messageId: 99,
    mediaGroupId: group,
    telegramFileId: "file-album-1",
    bytes: jpeg(1),
    mime: "image/jpeg",
    ext: "jpg",
  });
  ok("retry same file_id is duplicate", retry.ok && retry.duplicate);

  const flushed = flushPhotoGroup(`album:${chatId}:${group}`);
  ok("six proposals from album", flushed.publicIds.length === 6);
  ok("batch id assigned", flushed.batchId.startsWith("HB-"));
  ok("no missing files", flushed.missing.length === 0);
  for (const id of flushed.publicIds) {
    publicIds.push(id);
    const job = getJobByPublicId(id);
    const originals = listAssets(id, "ORIGINAL", 0);
    ok(`${id} has exactly one original`, originals.length === 1);
    const abs = join(dataDir, "content", originals[0].relativePath);
    ok(`${id} file exists`, existsSync(abs));
    ok(`${id} not published`, job?.status !== "PUBLISHED" && job?.status !== "SIMULATED");
  }
  const paths = publicIds.map((id) => listAssets(id, "ORIGINAL", 0)[0].relativePath);
  ok("no overwritten paths", new Set(paths).size === 6);
  const hashes = publicIds.map((id) => listAssets(id, "ORIGINAL", 0)[0].sha256);
  ok("six distinct hashes", new Set(hashes).size === 6);

  const slots = publicIds.map((id) => getJobByPublicId(id)?.recommendedPublishAt || "");
  ok("six distinct Panama slots", new Set(slots).size === 6);
  const sorted = [...slots].sort();
  let gapOk = true;
  for (let i = 1; i < sorted.length; i += 1) {
    if (Date.parse(sorted[i]) - Date.parse(sorted[i - 1]) < 36 * 3600 * 1000) gapOk = false;
  }
  ok("slots respect 36h gap", gapOk);

  const flushedAgain = flushPhotoGroup(`album:${chatId}:${group}`);
  ok("second flush does not duplicate jobs", flushedAgain.publicIds.length === 0);

  for (const id of publicIds) {
    const job = getJobByPublicId(id)!;
    saveVersion({
      job,
      version: 1,
      kind: "full",
      copy: "Homestead Services en Panamá. Trabajo de mantenimiento. Agenda tu servicio.",
      cta: "Agenda tu servicio",
      hashtags: "#HomesteadServices",
      prompt: "test",
      privacyNote: "",
    });
    updateJob(id, { status: "AWAITING_APPROVAL", approvedVersion: 1 });
  }
  snapshotBatchVersions(flushed.batchId);
  const approved = approvePhotoBatch(flushed.batchId, "test-operator");
  ok("batch approve ok", approved.ok === true);
  ok("batch did not publish", approved.ok && approved.published.length === 0);
  ok(
    "batch scheduled independently",
    approved.ok && approved.slots.length === 6 && approved.slots.every((slot, index, rows) => rows.every((other, j) => j === index || other.at !== slot.at)),
  );
  for (const id of publicIds) {
    ok(`${id} scheduled not live`, getJobByPublicId(id)?.status === "SCHEDULED");
  }

  const carousel = carouselSuggestionOnly(flushed.batchId);
  ok("carousel is suggestion only", carousel.includes("No cambié") && carousel.includes("Homestead Control"));
  ok("publisher carousel copy present", CAROUSEL_UNSUPPORTED.includes("carrusel") && CAROUSEL_UNSUPPORTED.includes("Homestead Control"));

  const batch = getPhotoBatch(flushed.batchId);
  ok("batch members are exact versions", Boolean(batch && batch.members.every((m) => m.version === 1)));

  const source = createContentJob({ chatId: "chat-split", userId: "u2" });
  for (let i = 1; i <= 5; i += 1) {
    storeOriginal({
      job: source,
      bytes: jpeg(40 + i),
      mime: "image/jpeg",
      ext: "jpg",
      telegramFileId: `legacy-${i}`,
    });
  }
  ok("legacy job kept 5 originals", originalCount(source.publicId) === 5);
  const split = splitMultiOriginalJob(source.publicId);
  ok("legacy split spawned 5 proposals", split.ok && split.spawned.length === 5);
  ok("legacy source cancelled not published", getJobByPublicId(source.publicId)?.status === "CANCELLED");
  ok("legacy originals conserved", originalCount(source.publicId) === 5);
  for (const id of split.ok ? split.spawned : []) {
    ok(`split ${id} one photo`, originalCount(id) === 1);
  }

  const published = createContentJob({ chatId: "chat-pub", userId: "u3" });
  for (let i = 1; i <= 3; i += 1) {
    storeOriginal({
      job: published,
      bytes: jpeg(80 + i),
      mime: "image/jpeg",
      ext: "jpg",
      telegramFileId: `pub-${i}`,
    });
  }
  updateJob(published.publicId, { status: "PUBLISHED" });
  const splitPub = splitMultiOriginalJob(published.publicId);
  ok("published job not cancelled", getJobByPublicId(published.publicId)?.status === "PUBLISHED");
  ok("published extras recovered", splitPub.ok && splitPub.spawned.length === 2);
  ok("published original still there", originalCount(published.publicId) === 3);

  if (failed) {
    console.error(`\n${failed} assertion(s) failed`);
    process.exit(1);
  }
  console.log("\nCONTENT PHOTO BATCH checks OK");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
