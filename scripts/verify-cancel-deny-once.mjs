/**
 * Directed: a single "no" after cancel prepare does not cancel.
 * Layer: functions + DB (tsx).
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import Database from "better-sqlite3";

process.env.DATA_DIR = process.env.DATA_DIR || "data/agent-dev";
process.env.NODE_ENV = "development";
process.env.AI_CONCIERGE_DRY_RUN = "false";
process.env.AI_CONCIERGE_CREATE_LEADS = "true";

const OUT =
  process.env.OUT_DIR || "docs/auditoria-homestead-app/evidence/deploy-candidate-eef0bfb";
mkdirSync(OUT, { recursive: true });

const { startConcierge } = await import("../src/lib/concierge-engine.ts");
const { getConversation, touchConversation } = await import("../src/lib/concierge-store.ts");
const { toolUpsertRequest, toolCancel } = await import("../src/lib/concierge/business-tools.ts");
const { createAppointment, getAppointment } = await import("../src/lib/revenue-store.ts");

const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
}

const tag = randomBytes(2).toString("hex");
const phone = `6562${String(1000 + (parseInt(tag, 16) % 8000)).padStart(4, "0")}`.slice(0, 8);
const convId = startConcierge("127.0.0.1", { test: `cancel-deny-${tag}` });
touchConversation(convId, {
  state: {
    ...getConversation(convId).state,
    primaryService: "plumbing",
    service: "plumbing",
    problem: `deny cancel ${tag}`,
    name: "Deny Cancel",
    phone,
    phoneE164: `+507${phone}`,
    contactStatus: "VALID",
    location: "Costa del Este",
    propertyType: "apartment",
    bookingIntent: true,
  },
});
const leadId = String((await toolUpsertRequest(convId, `deny cancel ${tag}`)).data?.publicId || "");
const apptId = createAppointment(leadId, "2026-10-28", "11:00", "CONFIRMED", {
  source: "CHAT",
  notes: `deny cancel ${tag}`,
});
touchConversation(convId, {
  state: {
    ...getConversation(convId).state,
    activeLeadId: leadId,
    appointmentId: apptId,
    preferredDate: "2026-10-28",
    preferredTime: "11:00",
  },
});

const prep = await toolCancel(convId, "appointment", false, {
  userText: "quiero cancelar la cita",
  turnId: `prep-deny-${tag}`,
});
check("prepare_ok", Boolean(prep.ok && prep.data?.awaitingConfirmation), prep);

const deny = await toolCancel(convId, "appointment", false, {
  userText: "no",
  turnId: `deny-${tag}`,
});
const appt = getAppointment(apptId);
const db = new Database(join(process.env.DATA_DIR, "homestead.sqlite"), { readonly: true });
const req = db.prepare(`SELECT status FROM service_requests WHERE public_id = ?`).get(leadId);
db.close();

check(
  "deny_does_not_cancel_appt",
  String(appt?.status || "") === "CONFIRMED",
  { appt: appt?.status, denyOk: deny.ok, denyData: deny.data },
);
check("deny_keeps_request_open", !/CANCELLED/i.test(String(req?.status || "")), req?.status);
check(
  "deny_reply_affirms_kept",
  Boolean(deny.data?.denied) || /no cancelo|queda|mantengo|dejo/i.test(String(deny.data?.reply || deny.message || "")),
  { denied: deny.data?.denied, reply: String(deny.data?.reply || "").slice(0, 160) },
);

const payload = { ok: checks.every((c) => c.ok), leadId, apptId, checks };
writeFileSync(join(OUT, "verify-cancel-deny-once.json"), JSON.stringify(payload, null, 2));
console.log(JSON.stringify({ ok: payload.ok, failed: checks.filter((c) => !c.ok).map((c) => c.name) }, null, 2));
process.exit(payload.ok ? 0 : 1);
