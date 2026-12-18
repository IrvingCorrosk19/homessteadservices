process.env.DATA_DIR = process.env.DATA_DIR || "data/agent-dev";
process.env.CONTROL_PUSH_ENABLED = "true";
process.env.CONTROL_PUSH_SUBJECT_ID = process.env.CONTROL_PUSH_SUBJECT_ID || "op:2";
import Database from "better-sqlite3";
const appt = process.argv[2];
if (!appt) {
  console.error("usage: verify-cancelled-reminder-for.mjs <appointmentId>");
  process.exit(2);
}
const { processDuePushReminders, drainControlPushOutbox } = await import("../src/lib/control-push.ts");
const db = new Database("data/agent-dev/homestead.sqlite");
const before = db
  .prepare(
    `SELECT COUNT(*) AS n FROM control_push_outbox WHERE event_type LIKE '%remind%' AND payload_json LIKE ?`,
  )
  .get(`%${appt}%`).n;
db.prepare(
  `UPDATE control_push_reminders SET fire_at = datetime('now', '-1 hour') WHERE appointment_id = ? AND status = 'CANCELLED'`,
).run(appt);
const due = await processDuePushReminders(Date.now() + 60_000);
const drained = await drainControlPushOutbox(8);
const after = db
  .prepare(
    `SELECT COUNT(*) AS n FROM control_push_outbox WHERE event_type LIKE '%remind%' AND payload_json LIKE ?`,
  )
  .get(`%${appt}%`).n;
const rows = db
  .prepare(`SELECT reminder_id, status, revision_key FROM control_push_reminders WHERE appointment_id = ?`)
  .all(appt);
const report = { appointmentId: appt, before, after, due, drained, rows, pass: after === before };
console.log(JSON.stringify(report, null, 2));
if (!report.pass) process.exit(1);
