import Database from "better-sqlite3";

const db = new Database("data/agent-dev/homestead.sqlite", { readonly: true });
const tables = db
  .prepare(
    `SELECT name FROM sqlite_master WHERE type='table' AND (
      name LIKE '%push%' OR name LIKE '%outbox%' OR name LIKE '%remind%'
    )`,
  )
  .all();
console.log("tables", tables.map((t) => t.name));
for (const t of ["control_push_outbox", "control_push_reminders", "automation_outbox", "revenue_appointments", "service_requests"]) {
  try {
    const n = db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
    console.log(t, n);
  } catch (e) {
    console.log(t, "ERR", e.message);
  }
}
try {
  console.log(
    "push_outbox",
    db
      .prepare(
        `SELECT event_type, status, correlation_id, substr(idempotency_key,1,70) AS k, created_at
         FROM control_push_outbox ORDER BY created_at DESC LIMIT 10`,
      )
      .all(),
  );
} catch (e) {
  console.log("push_outbox", e.message);
}
try {
  console.log(
    "reminders",
    db
      .prepare(
        `SELECT reminder_id, appointment_id, status, fire_at, last_error
         FROM control_push_reminders ORDER BY created_at DESC LIMIT 10`,
      )
      .all(),
  );
} catch (e) {
  console.log("reminders", e.message);
}
try {
  console.log(
    "hs_recent",
    db
      .prepare(
        `SELECT public_id, status, service, is_test, conversation_id, phone
         FROM service_requests ORDER BY created_at DESC LIMIT 5`,
      )
      .all(),
  );
} catch (e) {
  console.log("hs", e.message);
}
try {
  console.log(
    "appts",
    db
      .prepare(
        `SELECT appointment_id, lead_id, date, start_time, status, assigned_to, version
         FROM revenue_appointments ORDER BY created_at DESC LIMIT 5`,
      )
      .all(),
  );
} catch (e) {
  console.log("appts", e.message);
}
