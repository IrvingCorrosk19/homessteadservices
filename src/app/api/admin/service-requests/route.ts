import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/control-auth";
import { isRequestStatus, type RequestStatus } from "@/lib/admin-format";
import { listServiceRequestsForOps } from "@/lib/service-requests";
import {
  commercialFunnelCounts,
  commercialStageLabel,
  ensureCommercialSchema,
  listCommercialQueue,
  type CommercialQueue,
  type CommercialStage,
  COMMERCIAL_STAGES,
} from "@/lib/control-commercial";
import { getHomesteadDb } from "@/lib/service-requests";

export const runtime = "nodejs";

const QUEUES = new Set<CommercialQueue>([
  "new_uncontacted",
  "followups_today",
  "followups_overdue",
  "quotes_pending",
]);

export async function GET(request: Request) {
  const gate = await requireAdminSession(request);
  if (!gate.ok) {
    return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });
  }
  const url = new URL(request.url);
  const queueRaw = (url.searchParams.get("queue") || "").trim() as CommercialQueue | "";
  if (queueRaw && QUEUES.has(queueRaw)) {
    return NextResponse.json({
      ok: true,
      queue: queueRaw,
      requests: listCommercialQueue(queueRaw),
      funnel: commercialFunnelCounts(),
    });
  }

  const statusRaw = url.searchParams.get("status") || "ALL";
  if (statusRaw !== "ALL" && !isRequestStatus(statusRaw)) {
    return NextResponse.json({ ok: false, error: "invalid_status" }, { status: 400 });
  }
  const status = statusRaw as RequestStatus | "ALL";
  ensureCommercialSchema();
  const requests = listServiceRequestsForOps({
    q: url.searchParams.get("q") || undefined,
    status,
    service: url.searchParams.get("service") || undefined,
    from: url.searchParams.get("from") || undefined,
    to: url.searchParams.get("to") || undefined,
  }).map((row) => {
    const lead = getHomesteadDb()
      .prepare(
        `SELECT commercial_stage, next_follow_up_at, last_contact_at, quote_id FROM revenue_leads WHERE lead_id = ?`,
      )
      .get(row.publicId) as
      | {
          commercial_stage: string;
          next_follow_up_at: string | null;
          last_contact_at: string | null;
          quote_id: string;
        }
      | undefined;
    let stage = String(lead?.commercial_stage || "NEW").toUpperCase() as CommercialStage;
    if (!COMMERCIAL_STAGES.includes(stage)) stage = "NEW";
    let quoteTotal: number | null = null;
    let quoteStatus = "";
    if (lead?.quote_id) {
      const q = getHomesteadDb()
        .prepare("SELECT total, status FROM revenue_quotes WHERE quote_id = ?")
        .get(lead.quote_id) as { total: number | null; status: string } | undefined;
      if (q) {
        quoteTotal = q.total == null ? null : Number(q.total);
        quoteStatus = String(q.status || "");
      }
    }
    return {
      publicId: row.publicId,
      name: row.name,
      email: row.email,
      phone: row.phone,
      service: row.service,
      status: row.status,
      property: row.property,
      message: row.message,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      slaFirstAlertedAt: row.slaFirstAlertedAt,
      slaEscalatedAt: row.slaEscalatedAt,
      commercialStage: stage,
      commercialStageLabel: commercialStageLabel(stage),
      nextFollowUpAt: lead?.next_follow_up_at || null,
      lastContactAt: lead?.last_contact_at || null,
      quoteTotal,
      quoteStatus,
    };
  });
  return NextResponse.json({ ok: true, requests, funnel: commercialFunnelCounts() });
}
