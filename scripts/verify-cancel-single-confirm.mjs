/**
 * One valid pending cancel + first "sí" executes once (appointment and request scopes).
 * Re-prepare with same scope/target must not create a second pending.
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
  process.env.OUT_DIR || "docs/auditoria-homestead-app/evidence/browser-e2e-widget-remote";
mkdirSync(OUT, { recursive: true });
const dbPath = join(process.env.DATA_DIR, "homestead.sqlite");
const tag = randomBytes(2).toString("hex");

const { startConcierge } = await import("../src/lib/concierge-engine.ts");
const { getConversation, touchConversation } = await import("../src/lib/concierge-store.ts");
const { toolUpsertRequest, toolCancel } = await import("../src/lib/concierge/business-tools.ts");
const { createAppointment, getAppointment } = await import("../src/lib/revenue-store.ts");
const { buildRequestCard } = await import("../src/lib/concierge/service-request-lifecycle.ts");
const { parsePendingCancelAuth } = await import("../src/lib/concierge/operation-auth.ts");

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${detail}`);
}

function seed(id, phone, problem) {
  const c = getConversation(id);
  touchConversation(id, {
    state: {
      ...c.state,
      primaryService: "plumbing",
      service: "plumbing",
      problem,
      name: `Cancel ${phone.slice(-4)}`,
      phone,
      phoneE164: `+507${phone}`,
      contactStatus: "VALID",
      location: "San Francisco",
      propertyType: "house",
      bookingIntent: true,
    },
  });
}

const phone = `6551${String(1000 + (parseInt(tag, 16) % 8000)).padStart(4, "0")}`.slice(0, 8);
const convId = startConcierge("127.0.0.1", { test: `cancel-once-${tag}` });
seed(convId, phone, `cancel once ${tag}`);
const leadId = String((await toolUpsertRequest(convId, `cancel once ${tag}`)).data?.publicId || "");
seed(convId, phone, `cancel once ${tag}`);
const apptId = createAppointment(leadId, "2026-10-27", "10:00", "CONFIRMED", {
  source: "CHAT",
  notes: `cancel once ${tag}`,
});
touchConversation(convId, {
  state: {
    ...getConversation(convId).state,
    activeLeadId: leadId,
    appointmentId: apptId,
    preferredDate: "2026-10-27",
    preferredTime: "10:00",
    contactStatus: "VALID",
  },
});
record("seed_appt", Boolean(apptId && leadId), `lead=${leadId} appt=${apptId}`);

const prep1 = await toolCancel(convId, "appointment", false, {
  userText: "quiero cancelar la cita",
  turnId: `prep-a-${tag}`,
});
const auth1 = parsePendingCancelAuth(getConversation(convId)?.state.facts?.pendingCancelAuth);
record(
  "A_prepare",
  prep1.ok && prep1.data?.awaitingConfirmation && Boolean(auth1?.tokenHash),
  `token=${auth1?.tokenHash?.slice(0, 8)}`,
);

// Model mistakenly calls prepare again with "sí" — must execute, not re-prepare.
const confirmViaPrepare = await toolCancel(convId, "appointment", false, {
  userText: "sí",
  turnId: `prep-a2-${tag}`,
});
const apptAfter = getAppointment(apptId);
const authAfter = parsePendingCancelAuth(getConversation(convId)?.state.facts?.pendingCancelAuth);
const cardAfterApptCancel = buildRequestCard(getConversation(convId).state, leadId);
record(
  "A_si_executes_once",
  confirmViaPrepare.ok &&
    apptAfter?.status === "CANCELLED" &&
    !getConversation(convId)?.state.appointmentId &&
    (!authAfter || Boolean(authAfter.consumedAt) || !authAfter),
  `status=${apptAfter?.status} apptIdState=${getConversation(convId)?.state.appointmentId || ""} card.when=${cardAfterApptCancel?.when || ""} card.status=${cardAfterApptCancel?.status}`,
);
record(
  "A_card_when_empty",
  cardAfterApptCancel?.status === "open" &&
    !cardAfterApptCancel?.when &&
    cardAfterApptCancel?.preferredWhen === "2026-10-27 10:00",
  `when=${cardAfterApptCancel?.when || ""} preferredWhen=${cardAfterApptCancel?.preferredWhen || ""} status=${cardAfterApptCancel?.status}`,
);

// Second "sí" must not invent another cancel / re-prepare for gone appt
const secondSi = await toolCancel(convId, "appointment", false, {
  userText: "sí",
  turnId: `prep-a3-${tag}`,
});
record(
  "A_second_si_no_target",
  secondSi.ok === false && secondSi.code === "no_target",
  `ok=${secondSi.ok} code=${secondSi.code}`,
);

// B) Request cancel — prepare, re-prepare without affirm reuses, then sí once
const phone2 = `6552${String(1000 + (parseInt(tag, 16) % 8000)).padStart(4, "0")}`.slice(0, 8);
const conv2 = startConcierge("127.0.0.1", { test: `cancel-req-${tag}` });
seed(conv2, phone2, `cancel req ${tag}`);
const lead2 = String((await toolUpsertRequest(conv2, `cancel req ${tag}`)).data?.publicId || "");
seed(conv2, phone2, `cancel req ${tag}`);
touchConversation(conv2, {
  state: { ...getConversation(conv2).state, activeLeadId: lead2, contactStatus: "VALID" },
});
const prepR = await toolCancel(conv2, "request", false, {
  userText: "cancela la solicitud",
  turnId: `prep-r-${tag}`,
});
const tokenR1 = parsePendingCancelAuth(getConversation(conv2)?.state.facts?.pendingCancelAuth)?.tokenHash;
const reuse = await toolCancel(conv2, "request", false, {
  userText: "cancela la solicitud",
  turnId: `prep-r2-${tag}`,
});
const tokenR2 = parsePendingCancelAuth(getConversation(conv2)?.state.facts?.pendingCancelAuth)?.tokenHash;
record(
  "B_reprepare_reuses",
  reuse.ok && reuse.data?.reusedPending === true && tokenR1 === tokenR2,
  `reused=${reuse.data?.reusedPending} sameToken=${tokenR1 === tokenR2}`,
);
const confR = await toolCancel(conv2, "request", true, {
  userText: "sí",
  turnId: `conf-r-${tag}`,
});
const db = new Database(dbPath, { readonly: true });
const reqRow = db.prepare(`SELECT status FROM service_requests WHERE public_id = ?`).get(lead2);
db.close();
record(
  "B_si_cancels_request",
  confR.ok && /CANCELLED/i.test(String(reqRow?.status || "")),
  `status=${reqRow?.status} code=${confR.code || ""}`,
);

const payload = { ok: results.every((r) => r.ok), results, leadId, apptId, lead2 };
writeFileSync(join(OUT, "verify-cancel-single-confirm.json"), JSON.stringify(payload, null, 2));
console.log(JSON.stringify({ ok: payload.ok, failed: results.filter((r) => !r.ok).map((r) => r.name) }, null, 2));
process.exit(payload.ok ? 0 : 1);
