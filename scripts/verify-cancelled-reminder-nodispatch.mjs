/**
 * Prove cancelled reminders are not claimed/dispatched even if fire_at is due.
 */
process.env.DATA_DIR = process.env.DATA_DIR || "data/agent-dev";
process.env.HOMESTEAD_CONTROL_ISOLATED = process.env.HOMESTEAD_CONTROL_ISOLATED || "false";
process.env.CONTROL_PUSH_ENABLED = "true";
process.env.CONTROL_PUSH_SUBJECT_ID = process.env.CONTROL_PUSH_SUBJECT_ID || "op:2";

import Database from "better-sqlite3";
const { processDuePushReminders, drainControlPushOutbox } = await import("../src/lib/control-push.ts");

const db = new Database("data/agent-dev/homestead.sqlite");
const appt = "HA-4507c3ec";
const before = db
  .prepare(
    `SELECT COUNT(*) AS n FROM control_push_outbox
     WHERE event_type LIKE '%remind%' AND payload_json LIKE ?`,
  )
  .get(`%${appt}%`).n;

// Force fire_at into the past for cancelled rows only (does not revive them).
db.prepare(
  `UPDATE control_push_reminders
   SET fire_at = datetime('now', '-1 hour')
   WHERE appointment_id = ? AND status = 'CANCELLED'`,
).run(appt);

const due = await processDuePushReminders(Date.now() + 60_000);
const drained = await drainControlPushOutbox(8);
const after = db
  .prepare(
    `SELECT COUNT(*) AS n FROM control_push_outbox
     WHERE event_type LIKE '%remind%' AND payload_json LIKE ?`,
  )
  .get(`%${appt}%`).n;
const pending = db
  .prepare(`SELECT COUNT(*) AS n FROM control_push_reminders WHERE appointment_id = ? AND status = 'PENDING'`)
  .get(appt).n;
const claimed = db
  .prepare(`SELECT COUNT(*) AS n FROM control_push_reminders WHERE appointment_id = ? AND status = 'CLAIMED'`)
  .get(appt).n;

const report = {
  appointmentId: appt,
  dueResult: due,
  drained,
  reminderOutboxBefore: before,
  reminderOutboxAfter: after,
  pendingReminders: pending,
  claimedReminders: claimed,
  pass: after === before && pending === 0 && claimed === 0,
};
console.log(JSON.stringify(report, null, 2));
if (!report.pass) process.exit(1);
