/**
 * Controlled A06-only Control Push E2E (new request + reminder).
 *
 * - Creates is_test=0 fixture HS + HA assigned to op:2 aliases only
 * - Does NOT call Telegram/Meta/customer dispatch; removes automation outbox rows for the fixture
 * - Exercises: save→service_request.created path equivalent (one control.push.new_request),
 *   confirm+assign→30m America/Panama reminder, cancel/reschedule invalidate, force-due→FCM
 * - KEEP_OPEN=1 leaves fixtures for physical shade/tap on A06
 *
 * Usage (VPS homestead_web with DATA_DIR + n8n network):
 *   KEEP_OPEN=1 npx tsx scripts/control-push-a06-e2e.mjs
 */
import { randomUUID } from "node:crypto";

process.env.HOMESTEAD_CONTROL_ISOLATED = "false";
process.env.AUTOMATION_DISPATCH_ENABLED = "false";

const { getHomesteadDb, saveServiceRequest } = await import("../src/lib/service-requests.ts");
const {
  enqueueNewRequestPush,
  syncAppointmentPushReminder,
  cancelAppointmentPushReminders,
  setAppointmentAssignee,
  processDuePushReminders,
  drainControlPushOutbox,
  controlPushSubjectId,
  controlPushReminderOffsetLabel,
} = await import("../src/lib/control-push.ts");

const db = getHomesteadDb();
const stamp = Date.now().toString(36);
const keepOpen = String(process.env.KEEP_OPEN || "").trim() === "1";
const subjectId = controlPushSubjectId();

const report = {
  ok: false,
  subjectId,
  offset: controlPushReminderOffsetLabel(),
  timezone: process.env.HOMESTEAD_TIMEZONE || "America/Panama",
  solicitud_guardada: {},
  cita_confirmada: {},
  aviso_recibido_backend: {},
  recordatorio_recibido_backend: {},
  cancel_reprog: {},
  physical_note:
    "FCM accept / outbox DELIVERED ≠ recepción física. Verificar shade A06 con app cerrada (am kill) y tap.",
};

function countOutbox(corr, eventType) {
  return db
    .prepare(
      `SELECT status, COUNT(*) AS n FROM control_push_outbox
       WHERE correlation_id = ? AND event_type = ?
       GROUP BY status`,
    )
    .all(corr, eventType);
}

function countReminders(status, appt) {
  return db
    .prepare(
      `SELECT COUNT(*) AS n FROM control_push_reminders
       WHERE appointment_id = ? AND status = ?`,
    )
    .get(appt, status).n;
}

function scrubAutomationOutbox(correlationId) {
  const before = db
    .prepare(`SELECT COUNT(*) AS n FROM automation_outbox WHERE correlation_id = ?`)
    .get(correlationId).n;
  db.prepare(`DELETE FROM automation_outbox WHERE correlation_id = ?`).run(correlationId);
  return { removed: before };
}

// --- 1) Solicitud guardada (is_test=0) → un solo control.push.new_request ---
const saved = saveServiceRequest({
  name: `A06 Push E2E ${stamp}`,
  phone: `+5076${String(Date.now()).slice(-7)}`,
  email: `a06-push-e2e-${stamp}@example.invalid`,
  property: "house",
  service: "plumbing",
  message: `CONTROLLED A06-ONLY push e2e ${stamp}. No customer contact.`,
  photos: [],
  isTest: false,
});
const requestId = saved.publicId;
report.solicitud_guardada = {
  publicId: requestId,
  isTest: Boolean(saved.isTest),
  automationScrub: scrubAutomationOutbox(requestId),
};

// saveServiceRequest may already enqueue; ensure exactly one idempotent event
const firstPush = enqueueNewRequestPush(requestId, { isTest: false });
const dupPush = enqueueNewRequestPush(requestId, { isTest: false });
report.solicitud_guardada.pushEnqueue = { firstPush: Boolean(firstPush), dupSame: firstPush === dupPush };
if (firstPush && dupPush && firstPush !== dupPush) {
  throw new Error("new_request push not idempotent");
}

const drainedNew = await drainControlPushOutbox(8);
report.aviso_recibido_backend = {
  drained: drainedNew,
  outbox: countOutbox(requestId, "control.push.new_request"),
  n8n_or_fcm_accept: countOutbox(requestId, "control.push.new_request").some(
    (r) => r.status === "DELIVERED",
  ),
  physical_reception: "PENDING_A06_SHADE",
};

// --- 2) Cita confirmada + asignada a sujeto → recordatorio 30m ---
const appointmentId = `HA-A06-E2E-${stamp}`;
const now = new Date().toISOString();
const fmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Panama",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const parts = Object.fromEntries(
  fmt.formatToParts(new Date(Date.now() + 45 * 60_000)).map((p) => [p.type, p.value]),
);
const date = `${parts.year}-${parts.month}-${parts.day}`;
const time = `${parts.hour}:${parts.minute}`;

db.prepare(
  `INSERT INTO revenue_customers (name, phone, email, created_at, do_not_contact, is_test)
   VALUES (?, ?, ?, ?, 0, 0)`,
).run(`A06 Rem E2E ${stamp}`, `+5076${String(Date.now() + 1).slice(-7)}`, `a06-rem-${stamp}@example.invalid`, now);
const customerId = Number(db.prepare("SELECT last_insert_rowid() AS id").get().id);

const leadId = requestId;
db.prepare(
  `INSERT OR IGNORE INTO revenue_leads (
    lead_id, customer_id, created_at, updated_at, source, service_category, is_test, dry_run
  ) VALUES (?, ?, ?, ?, 'ADMIN', 'plumbing', 0, 1)`,
).run(leadId, customerId, now, now);

db.prepare(
  `INSERT INTO revenue_appointments (
    appointment_id, lead_id, customer_id, date, start_time, service, status,
    assigned_to, created_at, notes, source, version
  ) VALUES (?, ?, ?, ?, ?, 'plumbing', 'CONFIRMED', '', ?, 'a06-push-e2e', 'ADMIN', 1)`,
).run(appointmentId, leadId, customerId, date, time, now);

let sync = syncAppointmentPushReminder(appointmentId);
if (sync.scheduled) throw new Error("unassigned must not schedule");

const assigned = setAppointmentAssignee(appointmentId, "Irvin");
if (!assigned.ok) throw new Error(`assign failed: ${assigned.reason}`);
sync = syncAppointmentPushReminder(appointmentId);
if (!sync.scheduled) throw new Error(`expected schedule: ${sync.reason || "?"}`);

report.cita_confirmada = {
  appointmentId,
  leadId,
  date,
  time,
  assignedTo: "Irvin",
  subjectId,
  fireAt: sync.fireAt,
  reminderId: sync.reminderId,
  pending: countReminders("PENDING", appointmentId),
};

// Cancel invalidates
cancelAppointmentPushReminders(appointmentId, "e2e_cancel_probe");
report.cancel_reprog = {
  pendingAfterCancel: countReminders("PENDING", appointmentId),
  cancelledAfterCancel: countReminders("CANCELLED", appointmentId),
};
if (report.cancel_reprog.pendingAfterCancel !== 0) throw new Error("cancel left pending");

// Reschedule → exactly one pending
const parts2 = Object.fromEntries(
  fmt.formatToParts(new Date(Date.now() + 60 * 60_000)).map((p) => [p.type, p.value]),
);
const date2 = `${parts2.year}-${parts2.month}-${parts2.day}`;
const time2 = `${parts2.hour}:${parts2.minute}`;
db.prepare(
  `UPDATE revenue_appointments
   SET date = ?, start_time = ?, version = version + 1, status = 'RESCHEDULED'
   WHERE appointment_id = ?`,
).run(date2, time2, appointmentId);
sync = syncAppointmentPushReminder(appointmentId);
if (!sync.scheduled) throw new Error(`reschedule not scheduled: ${sync.reason || "?"}`);
report.cancel_reprog.reschedule = { date: date2, time: time2, pending: countReminders("PENDING", appointmentId) };
if (report.cancel_reprog.reschedule.pending !== 1) throw new Error("expected exactly 1 pending after reschedule");

// Force due → reminder outbox
db.prepare(
  `UPDATE control_push_reminders SET fire_at = ? WHERE appointment_id = ? AND status = 'PENDING'`,
).run(new Date(Date.now() - 2000).toISOString(), appointmentId);
const due = await processDuePushReminders(Date.now());
const drainedRem = await drainControlPushOutbox(8);
report.recordatorio_recibido_backend = {
  due,
  drained: drainedRem,
  outbox: countOutbox(appointmentId, "control.push.appointment_reminder"),
  n8n_or_fcm_accept: countOutbox(appointmentId, "control.push.appointment_reminder").some(
    (r) => r.status === "DELIVERED",
  ),
  physical_reception: "PENDING_A06_SHADE",
};

if (!keepOpen) {
  cancelAppointmentPushReminders(appointmentId, "e2e_done");
  db.prepare(`UPDATE revenue_appointments SET status = 'CANCELLED' WHERE appointment_id = ?`).run(appointmentId);
  db.prepare(`UPDATE service_requests SET status = 'CANCELLED' WHERE public_id = ?`).run(requestId);
  report.cleanup = { cancelled: true };
} else {
  report.cleanup = {
    keepOpen: true,
    tap_solicitud: `/solicitudes/${requestId}`,
    tap_cita: `/citas/${appointmentId}`,
  };
}

report.ok =
  Boolean(report.solicitud_guardada.publicId) &&
  Boolean(report.aviso_recibido_backend.n8n_or_fcm_accept) &&
  Boolean(report.cita_confirmada.pending === 1 || report.cancel_reprog.reschedule.pending === 1) &&
  Boolean(report.recordatorio_recibido_backend.n8n_or_fcm_accept) &&
  report.cancel_reprog.pendingAfterCancel === 0;

console.log(JSON.stringify(report, null, 2));
if (!report.ok) process.exit(1);
