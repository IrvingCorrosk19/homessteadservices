import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/control-auth";
import { commercialFunnelCounts } from "@/lib/control-commercial";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const gate = await requireAdminSession(request);
  if (!gate.ok) return NextResponse.json({ ok: false, error: gate.error }, { status: gate.status });
  return NextResponse.json({ ok: true, funnel: commercialFunnelCounts() });
}
