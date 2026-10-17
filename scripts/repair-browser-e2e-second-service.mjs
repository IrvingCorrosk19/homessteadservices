/**
 * Repair contaminated HS-000013 and cancel mis-created HS-000014 so the
 * second-service browser segment can be re-proven after the trade-isolation fix.
 */
import Database from "better-sqlite3";

const db = new Database("data/agent-dev/homestead.sqlite");
const convId = "845f7631-6463-41c8-965c-565b4f66f4c6";
const now = new Date().toISOString();

const plumbingMessage = [
  "[Asistente web Homestead]",
  "Plomería",
  "Zona: Costa del Este",
  "hola, se me tapa el lavamanos del bano",
  "Zona: Costa del Este. Tipo: apartment. Unidad: Y. ",
].join("\n");

const plumbingFacts = JSON.stringify({
  service: "plumbing",
  facts: {
    activeLeak: "reportada",
    propertyType: "apartment",
    unit: "Y",
    apartment: "Y",
    duration: "desde ayer",
    location: "Costa del Este",
    lastActiveRequestId: "HS-2026-000013",
  },
  photoCount: 0,
  urgency: "normal",
  bookingStrategy: "DIRECT_BOOKING",
  needsReview: false,
  location: "Costa del Este",
  preferredDate: "",
  preferredTime: "",
  lifecycle: "COLLECTING_DETAILS",
});

db.prepare(
  `UPDATE service_requests
   SET service = 'plumbing', message = ?, facts_json = ?, updated_at = ?, status = 'NEW'
   WHERE public_id = 'HS-2026-000013'`,
).run(plumbingMessage, plumbingFacts, now);

db.prepare(
  `UPDATE service_requests
   SET status = 'CANCELLED', updated_at = ?,
       message = message || '\n[E2E repair] cancelled — wrong trade (plumbing) on second-service create'
   WHERE public_id = 'HS-2026-000014'`,
).run(now);

const row = db.prepare(`SELECT state_json FROM concierge_conversations WHERE id = ?`).get(convId);
if (!row) {
  console.error("conversation not found");
  process.exit(1);
}
const state = JSON.parse(row.state_json);
state.primaryService = "plumbing";
state.service = "plumbing";
state.problem = "hola, se me tapa el lavamanos del bano";
state.activeLeadId = "HS-2026-000013";
state.appointmentId = "";
state.facts = {
  ...(state.facts || {}),
  pendingConfirmation: "SECOND_SERVICE_CHOICE",
  pendingSecondService: "electrical",
  parkedRequestId: "HS-2026-000013",
  parkedService: "plumbing",
  lastActiveRequestId: "HS-2026-000013",
};
db.prepare(`UPDATE concierge_conversations SET state_json = ?, lead_public_id = ?, updated_at = ? WHERE id = ?`).run(
  JSON.stringify(state),
  "HS-2026-000013",
  now,
  convId,
);

console.log(
  JSON.stringify(
    {
      repaired: "HS-2026-000013",
      cancelledWrong: "HS-2026-000014",
      pending: state.facts.pendingConfirmation,
      pendingSecondService: state.facts.pendingSecondService,
    },
    null,
    2,
  ),
);
