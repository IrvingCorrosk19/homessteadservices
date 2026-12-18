/**
 * Positive + negative reminder fire via sim receiver.
 *
 * Assignee path (supported): setAppointmentAssignee(appointmentId, "op:2")
 * from src/lib/control-push.ts (same helper as admin assign API).
 * createAppointment does NOT auto-assign; reminders require assignee match
 * CONTROL_PUSH_SUBJECT_ID / CONTROL_PUSH_ASSIGNEE_ALIASES.
 *
 * Usage:
 *   npx tsx scripts/verify-reminder-positive-fire.mjs <appointmentId>
 *
 * Env: DATA_DIR, CONTROL_PUSH_*, N8N_CONTROL_PUSH_WEBHOOK_URL → sim :8791
 */
process.env.DATA_DIR = process.env.DATA_DIR || "data/agent-dev";
process.env.HOMESTEAD_CONTROL_ISOLATED = process.env.HOMESTEAD_CONTROL_ISOLATED || "false";
process.env.CONTROL_PUSH_ENABLED = process.env.CONTROL_PUSH_ENABLED || "true";
process.env.CONTROL_PUSH_SUBJECT_ID = process.env.CONTROL_PUSH_SUBJECT_ID || "op:2";
process.env.CONTROL_PUSH_ASSIGNEE_ALIASES =
  process.env.CONTROL_PUSH_ASSIGNEE_ALIASES || "op:2,Irving CORRO,Irvin";

import Database from "better-sqlite3";
import { join } from "node:path";

const appointmentId = process.argv[2];
if (!appointmentId) {
  console.error("usage: verify-reminder-positive-fire.mjs <appointmentId>");
  process.exit(2);
}

const {
  setAppointmentAssignee,
  syncAppointmentPushReminder,
  processDuePushReminders,
  drainControlPushOutbox,
  cancelAppointmentPushReminders,
} = await import("../src/lib/control-push.ts");

const dbPath = join(process.env.DATA_DIR, "homestead.sqlite");
const db = new Database(dbPath);

const appt = db
  .prepare(
    `SELECT appointment_id, lead_id, date, start_time, status, assigned_to, version
     FROM revenue_appointments WHERE appointment_id = ?`,
  )
  .get(appointmentId);
if (!appt) {
  console.error(JSON.stringify({ ok: false, error: "appointment_not_found", appointmentId }));
  process.exit(1);
}

const remindBefore = db
  .prepare(
    `SELECT COUNT(*) AS n FROM control_push_outbox
     WHERE event_type LIKE '%remind%' AND payload_json LIKE ?`,
  )
  .get(`%${appointmentId}%`).n;

// Supported assignment path (not raw SQL inventing a different operator).
const assigned = setAppointmentAssignee(appointmentId, "op:2");
const synced = syncAppointmentPushReminder(appointmentId);

const pending = db
  .prepare(
    `SELECT reminder_id, fire_at, status, revision_key, subject_id
     FROM control_push_reminders
     WHERE appointment_id = ? AND status = 'PENDING'
     ORDER BY created_at DESC LIMIT 1`,
  )
  .get(appointmentId);

if (!pending) {
  console.log(
    JSON.stringify(
      {
        ok: false,
        error: "no_pending_reminder",
        assigned,
        synced,
        appt,
        hint: "Ensure CONTROL_PUSH_ENABLED and assignee aliases match op:2",
      },
      null,
      2,
    ),
  );
  process.exit(1);
}

// Isolated clock advance: only this PENDING row's fire_at → past (fixture, not production clock).
db.prepare(
  `UPDATE control_push_reminders SET fire_at = datetime('now', '-2 minutes') WHERE reminder_id = ? AND status = 'PENDING'`,
).run(pending.reminder_id);

const due1 = await processDuePushReminders(Date.now() + 60_000);
const drain1 = await drainControlPushOutbox(16);

const remindAfterPositive = db
  .prepare(
    `SELECT COUNT(*) AS n FROM control_push_outbox
     WHERE event_type LIKE '%remind%' AND payload_json LIKE ?`,
  )
  .get(`%${appointmentId}%`).n;

const outboxRow = db
  .prepare(
    `SELECT event_id, event_type, status, attempts, idempotency_key, payload_json
     FROM control_push_outbox
     WHERE event_type LIKE '%remind%' AND payload_json LIKE ?
     ORDER BY created_at DESC LIMIT 1`,
  )
  .get(`%${appointmentId}%`);

// Idempotency: process again — must not create another remind outbox row for same revision.
const due2 = await processDuePushReminders(Date.now() + 60_000);
const drain2 = await drainControlPushOutbox(8);
const remindAfterIdem = db
  .prepare(
    `SELECT COUNT(*) AS n FROM control_push_outbox
     WHERE event_type LIKE '%remind%' AND payload_json LIKE ?`,
  )
  .get(`%${appointmentId}%`).n;

const key = String(outboxRow?.idempotency_key || "");
const positiveOk =
  assigned.ok &&
  Boolean(synced.scheduled) &&
  remindAfterPositive > remindBefore &&
  remindAfterIdem === remindAfterPositive &&
  outboxRow &&
  (key.includes("op:2") ||
    key.includes(":PUSH_REMINDER:") ||
    key.includes(appointmentId));

const report = {
  ok: Boolean(positiveOk),
  appointmentId,
  assigneePath: "setAppointmentAssignee(appointmentId, 'op:2') → syncAppointmentPushReminder",
  subjectId: process.env.CONTROL_PUSH_SUBJECT_ID,
  assigned,
  synced,
  pendingBeforeFire: pending,
  due1,
  drain1,
  due2,
  drain2,
  remindOutboxBefore: remindBefore,
  remindOutboxAfterPositive: remindAfterPositive,
  remindOutboxAfterIdempotency: remindAfterIdem,
  latestRemindOutbox: outboxRow
    ? {
        event_id: outboxRow.event_id,
        event_type: outboxRow.event_type,
        status: outboxRow.status,
        attempts: outboxRow.attempts,
        idempotency_key: outboxRow.idempotency_key,
      }
    : null,
  note:
    "After reschedule/cancel in the browser journey, re-run verify-cancelled-reminder-nodispatch.mjs on superseded rows.",
};

console.log(JSON.stringify(report, null, 2));
if (!report.ok) process.exit(1);
