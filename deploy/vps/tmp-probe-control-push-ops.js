const Database = require("better-sqlite3");
const db = new Database("/app/data/homestead.sqlite", { readonly: true });
const tables = db
  .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
  .all()
  .map((r) => r.name)
  .filter((n) => /push|fcm|device|operator|outbox|telegram/i.test(n));
console.log("tables=" + tables.join(","));
try {
  const devices = db
    .prepare(
      `SELECT subject_id, platform, env, length(token) AS token_len,
              CASE WHEN revoked_at IS NULL THEN 0 ELSE 1 END AS revoked,
              updated_at, last_seen_at
       FROM control_push_devices
       ORDER BY updated_at DESC LIMIT 10`,
    )
    .all();
  console.log("devices=" + JSON.stringify(devices));
} catch (e) {
  console.log("devices_err=" + e.message);
}
try {
  console.log(
    "push_outbox=" +
      JSON.stringify(
        db
          .prepare(
            "SELECT event_type, status, count(*) AS c FROM control_push_outbox GROUP BY event_type, status",
          )
          .all(),
      ),
  );
} catch (e) {
  console.log("push_outbox_err=" + e.message);
}
try {
  console.log(
    "reminders=" +
      JSON.stringify(
        db.prepare("SELECT status, count(*) AS c FROM control_push_reminders GROUP BY status").all(),
      ),
  );
} catch (e) {
  console.log("reminders_err=" + e.message);
}
try {
  console.log(
    "operators=" +
      JSON.stringify(
        db
          .prepare(
            `SELECT id, role, display_name, telegram_chat_id, active,
                    notify_requests, notify_appointments, notify_content
             FROM telegram_operators ORDER BY id`,
          )
          .all(),
      ),
  );
} catch (e) {
  console.log("ops_err=" + e.message);
}
try {
  console.log(
    "automation_outbox=" +
      JSON.stringify(
        db
          .prepare(
            "SELECT event_type, status, count(*) AS c FROM automation_outbox GROUP BY event_type, status ORDER BY 1,2",
          )
          .all(),
      ),
  );
} catch (e) {
  console.log("ao_err=" + e.message);
}
try {
  const pending = db
    .prepare(
      `SELECT event_id, event_type, status, attempts, last_error, next_attempt_at
       FROM automation_outbox
       WHERE status IN ('PENDING','PROCESSING','FAILED')
         AND event_type IN (
           'service_request.created','service_request.cancelled','appointment.cancelled'
         )
       ORDER BY created_at DESC LIMIT 20`,
    )
    .all();
  console.log("ops_outbox_open=" + JSON.stringify(pending));
} catch (e) {
  console.log("ops_outbox_open_err=" + e.message);
}
