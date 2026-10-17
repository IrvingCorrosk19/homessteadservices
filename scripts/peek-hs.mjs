import Database from "better-sqlite3";
const id = process.argv[2] || "HS-2026-000013";
const db = new Database("data/agent-dev/homestead.sqlite", { readonly: true });
const cols = db.prepare("PRAGMA table_info(service_requests)").all().map((c) => c.name);
const row = db.prepare(`SELECT * FROM service_requests WHERE public_id = ?`).get(id);
const appts = db
  .prepare(`SELECT * FROM revenue_appointments WHERE lead_id = ? ORDER BY created_at DESC`)
  .all(id);
const outbox = db
  .prepare(
    `SELECT event_id, event_type, status, attempts, created_at, delivered_at, payload_json
     FROM control_push_outbox WHERE payload_json LIKE ? ORDER BY created_at DESC LIMIT 10`,
  )
  .all(`%${id}%`);
const reminders = db
  .prepare(
    `SELECT * FROM control_push_reminders WHERE appointment_id IN (
       SELECT appointment_id FROM revenue_appointments WHERE lead_id = ?
     ) ORDER BY created_at DESC`,
  )
  .all(id);
console.log(
  JSON.stringify(
    {
      hs: row
        ? {
            public_id: row.public_id,
            name: row.name,
            phone: row.phone,
            status: row.status,
            service: row.service,
            conversation_id: row.conversation_id,
            message: row.message,
            facts_json: row.facts_json,
          }
        : null,
      appointments: appts.map((a) => ({
        appointment_id: a.appointment_id,
        date: a.date,
        start_time: a.start_time,
        end_time: a.end_time,
        status: a.status,
        assigned_to: a.assigned_to,
        version: a.version,
      })),
      outbox: outbox.map((o) => ({
        event_id: o.event_id,
        event_type: o.event_type,
        status: o.status,
        attempts: o.attempts,
        created_at: o.created_at,
        delivered_at: o.delivered_at,
      })),
      reminders: reminders.map((r) => ({
        reminder_id: r.reminder_id,
        appointment_id: r.appointment_id,
        status: r.status,
        fire_at: r.fire_at,
        offset_label: r.offset_label,
        revision_key: r.revision_key,
      })),
    },
    null,
    2,
  ),
);
