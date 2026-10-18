import { NextResponse } from "next/server";
import { controlActor, requireAdminMutation, requireAdminSession } from "@/lib/control-auth";
import { PUBLIC_ID_PATTERN } from "@/lib/admin-format";
import {
  COMMERCIAL_STAGES,
  getCommercialSnapshot,
  recordContact,
  setCommercialStage,
  setFollowUp,
  type CommercialStage,
} from "@/lib/control-commercial";

type Params = { params: Promise<{ requestId: string }> };

export const runtime = "nodejs";

export async function GET(request: Request, { params }: Params) {
  const gate = await requireAdminSession(request);
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });
  const { requestId } = await params;
  if (!PUBLIC_ID_PATTERN.test(requestId)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }
  const commercial = getCommercialSnapshot(requestId);
  if (!commercial) return NextResponse.json({ ok: false, error: "missing" }, { status: 404 });
  return NextResponse.json({ ok: true, commercial });
}

export async function POST(request: Request, { params }: Params) {
  const gate = await requireAdminMutation(request);
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });
  const { requestId } = await params;
  if (!PUBLIC_ID_PATTERN.test(requestId)) {
    return NextResponse.json({ ok: false, error: "invalid_id" }, { status: 400 });
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ ok: false, error: "invalid_body" }, { status: 400 });
  const actor = controlActor(request);
  const action = String(body.action || "");

  if (action === "record_contact") {
    const result = recordContact({
      requestId,
      channel: String(body.channel || ""),
      result: String(body.result || ""),
      note: body.note != null ? String(body.note) : undefined,
      actor,
      idempotencyKey: body.idempotencyKey != null ? String(body.idempotencyKey) : undefined,
      nextAction: body.nextAction != null ? String(body.nextAction) : undefined,
      nextFollowUpAt:
        body.nextFollowUpAt === null
          ? null
          : body.nextFollowUpAt != null
            ? String(body.nextFollowUpAt)
            : undefined,
    });
    if (!result.ok) return NextResponse.json(result, { status: 400 });
    return NextResponse.json(result);
  }

  if (action === "set_stage") {
    const stage = String(body.stage || "").toUpperCase() as CommercialStage;
    if (!COMMERCIAL_STAGES.includes(stage)) {
      return NextResponse.json({ ok: false, error: "invalid_stage" }, { status: 400 });
    }
    const result = setCommercialStage(requestId, stage, actor, {
      lostReason: body.lostReason != null ? String(body.lostReason) : undefined,
      owner: body.owner != null ? String(body.owner) : undefined,
    });
    if (!result.ok) return NextResponse.json(result, { status: 400 });
    return NextResponse.json(result);
  }

  if (action === "set_followup") {
    const result = setFollowUp({
      requestId,
      nextFollowUpAt: body.nextFollowUpAt === null ? null : String(body.nextFollowUpAt || ""),
      nextAction: body.nextAction != null ? String(body.nextAction) : undefined,
      actor,
      complete: body.complete === true,
    });
    if (!result.ok) return NextResponse.json(result, { status: 400 });
    return NextResponse.json(result);
  }

  return NextResponse.json({ ok: false, error: "unknown_action" }, { status: 400 });
}
