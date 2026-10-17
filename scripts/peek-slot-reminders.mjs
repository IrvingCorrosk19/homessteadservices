import Database from "better-sqlite3";

const db = new Database("data/agent-dev/homestead.sqlite", { readonly: true });
const date = process.argv[2] || "2026-10-18";
const apptId = process.argv[3] || "HA-4507c3ec";

const appts = db
  .prepare(
    `SELECT appointment_id, lead_id, date, start_time, status, version
     FROM revenue_appointments WHERE date = ? ORDER BY start_time`,
  )
  .all(date);

const reminders = db
  .prepare(
    `SELECT reminder_id, appointment_id, status, fire_at, offset_label, revision_key
     FROM control_push_reminders WHERE appointment_id = ? ORDER BY created_at DESC`,
  )
  .all(apptId);

const pendingDue = db
  .prepare(
    `SELECT reminder_id, appointment_id, status, fire_at
     FROM control_push_reminders
     WHERE status = 'PENDING' AND fire_at <= datetime('now', '+2 days')`,
  )
  .all();

const outbox = db
  .prepare(
    `SELECT event_id, event_type, status, attempts, created_at, delivered_at
     FROM control_push_outbox
     WHERE event_type LIKE '%remind%' OR payload_json LIKE ?
     ORDER BY created_at DESC LIMIT 20`,
  )
  .all(`%${apptId}%`);

console.log(
  JSON.stringify(
    {
      date,
      appointmentsOnDate: appts,
      activeOn10: appts.filter((a) => a.start_time === "10:00" && a.status !== "CANCELLED"),
      reminders,
      pendingDueReminders: pendingDue,
      outboxRelated: outbox,
    },
    null,
    2,
  ),
);
