/**
 * After book/reschedule persisted, recovery reply must state exact when and not ask to repeat.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";

process.env.DATA_DIR = process.env.DATA_DIR || "data/agent-dev";
process.env.NODE_ENV = "development";
process.env.AI_CONCIERGE_DRY_RUN = "false";
process.env.AI_CONCIERGE_CREATE_LEADS = "true";

const OUT =
  process.env.OUT_DIR || "docs/auditoria-homestead-app/evidence/browser-e2e-widget-remote";
mkdirSync(OUT, { recursive: true });
const tag = randomBytes(2).toString("hex");

const { startConcierge } = await import("../src/lib/concierge-engine.ts");
const { getConversation, touchConversation } = await import("../src/lib/concierge-store.ts");
const { toolUpsertRequest } = await import("../src/lib/concierge/business-tools.ts");
const { createAppointment, rescheduleAppointment } = await import("../src/lib/revenue-store.ts");
const { recoveryReply, buildConfirmedRecovery } = await import("../src/lib/concierge/agent-turn.ts");

const phone = `6544${String(1000 + (parseInt(tag, 16) % 8000)).padStart(4, "0")}`.slice(0, 8);
const convId = startConcierge("127.0.0.1", { test: `recovery-${tag}` });
const conv0 = getConversation(convId);
touchConversation(convId, {
  state: {
    ...conv0.state,
    primaryService: "plumbing",
    service: "plumbing",
    problem: `recovery ${tag}`,
    name: `Recovery ${phone.slice(-4)}`,
    phone,
    phoneE164: `+507${phone}`,
    contactStatus: "VALID",
    location: "Obarrio",
    propertyType: "house",
    bookingIntent: true,
  },
});
const leadId = String((await toolUpsertRequest(convId, `recovery ${tag}`)).data?.publicId || "");
const apptId = createAppointment(leadId, "2026-10-28", "14:00", "CONFIRMED", {
  source: "CHAT",
  notes: `recovery ${tag}`,
});
rescheduleAppointment(apptId, "2026-10-28", "10:00", { actor: "concierge" });
touchConversation(convId, {
  state: {
    ...getConversation(convId).state,
    activeLeadId: leadId,
    appointmentId: apptId,
    preferredDate: "2026-10-28",
    preferredTime: "10:00",
  },
});

const confirmed = buildConfirmedRecovery(convId, [
  { name: "reschedule", ok: true },
  { name: "finalize_turn", ok: false },
]);
const reply = recoveryReply("openai_timeout", confirmed);
const checks = {
  bookedFlag: confirmed.bookedOrRescheduled === true,
  whenExact: confirmed.appointmentWhen === "2026-10-28 10:00",
  replyHasWhen: /2026-10-28\s+10:00/.test(reply),
  noReintentar: !/reintent/i.test(reply),
  noAskRepeat: /no hace falta repetir/i.test(reply) || /ya qued[oó] guardado/i.test(reply),
};
const ok = Object.values(checks).every(Boolean);

const payload = {
  ok,
  confirmed,
  reply,
  checks,
};
writeFileSync(join(OUT, "verify-recovery-after-persist.json"), JSON.stringify(payload, null, 2));
console.log(JSON.stringify(payload, null, 2));
process.exit(ok ? 0 : 1);
