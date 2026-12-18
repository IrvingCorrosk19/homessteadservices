/**
 * Documents + verifies admin assign path for reminders (no auto-assign).
 * POST semantics mirrored: setAppointmentAssignee → syncAppointmentPushReminder.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import Database from "better-sqlite3";

process.env.DATA_DIR = process.env.DATA_DIR || "data/agent-dev";
process.env.CONTROL_PUSH_ENABLED = "true";
process.env.CONTROL_PUSH_SUBJECT_ID = process.env.CONTROL_PUSH_SUBJECT_ID || "op:2";
process.env.CONTROL_PUSH_ASSIGNEE_ALIASES =
  process.env.CONTROL_PUSH_ASSIGNEE_ALIASES || "op:2,Irving CORRO,Irvin";
process.env.HOMESTEAD_CONTROL_ISOLATED = "false";

const OUT =
  process.env.OUT_DIR || "docs/auditoria-homestead-app/evidence/browser-e2e-widget-remote";
mkdirSync(OUT, { recursive: true });
const tag = randomBytes(2).toString("hex");
const dbPath = join(process.env.DATA_DIR, "homestead.sqlite");

const { startConcierge } = await import("../src/lib/concierge-engine.ts");
const { getConversation, touchConversation } = await import("../src/lib/concierge-store.ts");
const { toolUpsertRequest } = await import("../src/lib/concierge/business-tools.ts");
const { createAppointment, getAppointment } = await import("../src/lib/revenue-store.ts");
const { setAppointmentAssignee, syncAppointmentPushReminder } = await import(
  "../src/lib/control-push.ts"
);

const phone = `6522${String(1000 + (parseInt(tag, 16) % 8000)).padStart(4, "0")}`.slice(0, 8);
const convId = startConcierge("127.0.0.1", { test: `assign-${tag}` });
touchConversation(convId, {
  state: {
    ...getConversation(convId).state,
    primaryService: "plumbing",
    service: "plumbing",
    problem: `assign path ${tag}`,
    name: `Assign ${phone.slice(-4)}`,
    phone,
    phoneE164: `+507${phone}`,
    contactStatus: "VALID",
    location: "Costa del Este",
    propertyType: "house",
    bookingIntent: true,
  },
});
const leadId = String((await toolUpsertRequest(convId, `assign ${tag}`)).data?.publicId || "");
const apptId = createAppointment(leadId, "2026-11-10", "15:00", "CONFIRMED", {
  source: "CHAT",
  notes: `assign ${tag}`,
});
const before = getAppointment(apptId);
const syncBefore = syncAppointmentPushReminder(apptId);
const assigned = setAppointmentAssignee(apptId, "op:2");
const syncAfter = syncAppointmentPushReminder(apptId);
const after = getAppointment(apptId);
const db = new Database(dbPath, { readonly: true });
const pending = db
  .prepare(
    `SELECT reminder_id, status, subject_id FROM control_push_reminders
     WHERE appointment_id = ? AND status = 'PENDING' ORDER BY created_at DESC LIMIT 1`,
  )
  .get(apptId);
db.close();

const ok =
  Boolean(apptId) &&
  !before?.assignedTo &&
  assigned.ok &&
  after?.assignedTo === "op:2" &&
  syncBefore.scheduled === false &&
  syncAfter.scheduled === true &&
  Boolean(pending);

const payload = {
  ok,
  adminPath:
    "POST /api/admin/appointments/[appointmentId] { action:'assign', assignedTo:'op:2' } → setAppointmentAssignee → syncAppointmentPushReminder",
  noAutoAssign: "createAppointment does not set assigned_to",
  beforeAssignee: before?.assignedTo || "",
  afterAssignee: after?.assignedTo || "",
  syncBefore,
  syncAfter,
  pending,
  apptId,
  leadId,
};
writeFileSync(join(OUT, "verify-admin-assign-reminder-path.json"), JSON.stringify(payload, null, 2));
console.log(JSON.stringify(payload, null, 2));
process.exit(ok ? 0 : 1);
