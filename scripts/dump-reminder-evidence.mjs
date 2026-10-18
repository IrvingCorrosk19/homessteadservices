import Database from "better-sqlite3";
import { writeFileSync, mkdirSync } from "node:fs";
const out = "docs/auditoria-homestead-app/evidence/browser-e2e-widget-remote";
mkdirSync(out, { recursive: true });
const db = new Database("data/agent-dev/homestead.sqlite", { readonly: true });
const appointmentId = "HA-b47860fd";
const outbox = db
  .prepare(
    "SELECT event_id,event_type,status,attempts,idempotency_key,created_at FROM control_push_outbox WHERE event_type LIKE '%remind%' AND payload_json LIKE ? ORDER BY created_at",
  )
  .all(`%${appointmentId}%`);
const reminders = db
  .prepare(
    "SELECT reminder_id,status,revision_key,fire_at,subject_id FROM control_push_reminders WHERE appointment_id=?",
  )
  .all(appointmentId);
writeFileSync(
  `${out}/verify-reminder-positive.json`,
  JSON.stringify(
    {
      appointmentId,
      assigneePath: "setAppointmentAssignee(appointmentId, 'op:2') → syncAppointmentPushReminder",
      outbox,
      reminders,
    },
    null,
    2,
  ),
);
console.log("wrote", outbox.length, "outbox", reminders.length, "reminders");
