import { NextResponse } from "next/server";
import { controlActor, requireAdminMutation, requireAdminSession } from "@/lib/control-auth";
import { PUBLIC_ID_PATTERN } from "@/lib/admin-format";
import {
  acceptQuoteByAdmin,
  getCommercialSnapshot,
  markQuoteSentByAdmin,
  rejectQuoteByAdmin,
  saveQuoteDraft,
  type QuoteLineInput,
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
  return NextResponse.json({
    ok: true,
    quote: commercial.quote,
    commercialStage: commercial.commercialStage,
    disclaimer: "Documento comercial interno. No es factura fiscal.",
  });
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
  const action = String(body.action || "save_draft");

  if (action === "save_draft") {
    const rawItems = Array.isArray(body.items) ? body.items : [];
    const items: QuoteLineInput[] = rawItems.map((it) => {
      const row = it as Record<string, unknown>;
      return {
        description: String(row.description || ""),
        quantity: Number(row.quantity),
        unitPrice: Number(row.unitPrice ?? row.unit_price),
      };
    });
    const result = saveQuoteDraft({
      requestId,
      actor,
      items,
      discount: body.discount != null ? Number(body.discount) : 0,
      taxRate: body.taxRate === null || body.taxRate === undefined ? null : Number(body.taxRate),
      taxLabel: body.taxLabel != null ? String(body.taxLabel) : "",
      scopeText: body.scopeText != null ? String(body.scopeText) : "",
      exclusionsText: body.exclusionsText != null ? String(body.exclusionsText) : "",
      terms: body.terms != null ? String(body.terms) : "",
      validUntil: body.validUntil != null ? String(body.validUntil) : null,
      currency: body.currency != null ? String(body.currency) : "PAB",
    });
    if (!result.ok) return NextResponse.json(result, { status: 400 });
    return NextResponse.json(result);
  }

  const quoteId = String(body.quoteId || "");
  if (!quoteId) return NextResponse.json({ ok: false, error: "quote_id_required" }, { status: 400 });

  if (action === "mark_sent") {
    const result = markQuoteSentByAdmin(quoteId, actor);
    if (!result.ok) return NextResponse.json(result, { status: 400 });
    return NextResponse.json(result);
  }
  if (action === "accept") {
    const result = acceptQuoteByAdmin(quoteId, actor);
    if (!result.ok) return NextResponse.json(result, { status: 400 });
    return NextResponse.json(result);
  }
  if (action === "reject") {
    const result = rejectQuoteByAdmin(quoteId, actor, String(body.reason || ""));
    if (!result.ok) return NextResponse.json(result, { status: 400 });
    return NextResponse.json(result);
  }

  return NextResponse.json({ ok: false, error: "unknown_action" }, { status: 400 });
}
