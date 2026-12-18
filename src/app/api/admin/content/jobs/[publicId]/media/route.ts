import { NextResponse } from "next/server";
import { controlActor, requireAdminMutation, requireAdminSession } from "@/lib/control-auth";
import {
  getJobByPublicId,
  latestVersion,
  listAssets,
} from "@/lib/content-catalog";
import { applyContentEditAtomic, assertContentJobEditable, assertExpectedContentVersion } from "@/lib/content-edit-guard";
import { CONTENT_ID_PATTERN } from "@/lib/content-types";
import { listAllBrandedFeeds, listOrderedBrandedFeeds } from "@/lib/content-multi-photo";

export const runtime = "nodejs";

type Params = { params: Promise<{ publicId: string }> };

export async function GET(request: Request, { params }: Params) {
  const gate = await requireAdminSession(request);
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });
  const { publicId } = await params;
  if (!CONTENT_ID_PATTERN.test(publicId)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }
  const job = getJobByPublicId(publicId);
  if (!job) return NextResponse.json({ ok: false, error: "missing" }, { status: 404 });
  const contentVersion = latestVersion(publicId)?.version || 0;
  const brandVersion = job.approvedVersion || listAssets(publicId, "BRANDED").at(-1)?.version || 1;
  const media = listOrderedBrandedFeeds(publicId, brandVersion, job.mediaOrderJson).map((asset, index) => ({
    assetId: asset.id,
    index,
    width: asset.width,
    height: asset.height,
    size: asset.size,
    sha256: asset.sha256,
    role: asset.role,
    filename: asset.storedFilename,
  }));
  const retained = listAllBrandedFeeds(publicId).length;
  return NextResponse.json({
    ok: true,
    publicId,
    format: job.format,
    publishMode: job.publishMode || (job.format === "CAROUSEL" ? "album" : "separate"),
    mediaOrderJson: job.mediaOrderJson,
    media,
    retainedAssetCount: retained,
    approvedVersion: job.approvedVersion,
    contentVersion,
  });
}

/**
 * Reorder / soft-remove slides. Never deletes asset rows.
 * Requires client revision (expectedVersion|version); no server-side substitution.
 * State + revision checked inside the same atomic bump as the save.
 */
export async function POST(request: Request, { params }: Params) {
  const gate = await requireAdminMutation(request);
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });
  const { publicId } = await params;
  if (!CONTENT_ID_PATTERN.test(publicId)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }
  const job = getJobByPublicId(publicId);
  if (!job) return NextResponse.json({ ok: false, error: "missing" }, { status: 404 });
  const body = (await request.json().catch(() => ({}))) as {
    order?: number[];
    remove?: number[];
    expectedVersion?: number;
    version?: number;
  };
  // Client must send revision — never fall back to server current.
  const clientVersion = body.expectedVersion ?? body.version;
  const versionGate = assertExpectedContentVersion(publicId, clientVersion);
  if (!versionGate.ok) {
    return NextResponse.json(
      { ok: false, error: versionGate.error, current: versionGate.current },
      { status: 409 },
    );
  }
  const editable = assertContentJobEditable(publicId);
  if (!editable.ok) {
    return NextResponse.json({ ok: false, error: editable.error, version: editable.version }, { status: 409 });
  }

  const brandVersion = job.approvedVersion || listAssets(publicId, "BRANDED").at(-1)?.version || 1;
  const current = listOrderedBrandedFeeds(publicId, brandVersion, job.mediaOrderJson);
  const remove = new Set((body.remove || []).map(Number).filter((n) => n > 0));
  let next = current.filter((a) => !remove.has(a.id));
  if (Array.isArray(body.order) && body.order.length) {
    const byId = new Map(next.map((a) => [a.id, a]));
    const ordered: typeof next = [];
    for (const id of body.order.map(Number)) {
      const hit = byId.get(id);
      if (hit) {
        ordered.push(hit);
        byId.delete(id);
      }
    }
    // Do not append leftover IDs that were intentionally left out of `order`.
    next = ordered;
  }
  if (next.length < 1) {
    return NextResponse.json({ ok: false, error: "media_empty" }, { status: 400 });
  }

  const isAlbum = next.length >= 2;
  const orderJson = JSON.stringify(next.map((a) => a.id));
  const actor = controlActor(request).slice(0, 80);
  const applied = applyContentEditAtomic({
    publicId,
    expectedVersion: Number(clientVersion),
    kind: "image",
    actor,
    event: "CONTENT_MEDIA_CHANGED",
    copy: job.selectedCaption || "",
    cta: "Agenda en homestead.lat",
    hashtags: "#HomesteadServices #Panama",
    prompt: "media-reorder",
    privacyNote: `soft_remove=${[...remove].join(",") || "none"}`,
    mediaOrderJson: orderJson,
    jobPatch: {
      mediaOrderJson: orderJson,
      format: isAlbum ? "CAROUSEL" : "SINGLE_IMAGE",
      publishMode: isAlbum ? "album" : "separate",
      approvedVersion: null,
      approvedAt: null,
      status: "AWAITING_APPROVAL",
      lastError: "media_changed",
    },
  });
  if (!applied.ok) {
    return NextResponse.json(
      { ok: false, error: applied.error, current: applied.current, version: applied.version },
      { status: 409 },
    );
  }

  return NextResponse.json({
    ok: true,
    publicId,
    mediaCount: next.length,
    approvalCleared: true,
    publishMode: isAlbum ? "album" : "separate",
    order: next.map((a) => a.id),
    assetsRetained: true,
    retainedAssetCount: listAllBrandedFeeds(publicId).length,
    removedFromOrder: [...remove],
    contentVersion: applied.version,
    previousVersion: Number(clientVersion),
  });
}
