const Database = require("better-sqlite3");
const db = new Database("/app/data/homestead.sqlite");
const cols = db.prepare("PRAGMA table_info(automation_outbox)").all().map((c) => c.name);
console.log("outbox_cols=" + cols.join(","));
const leads = ["HS-2026-000142", "HS-2026-000143"];
for (const lead of leads) {
  const pending = db
    .prepare(
      `SELECT event_type, status, correlation_id FROM automation_outbox WHERE correlation_id = ? AND status IN ('PENDING','FAILED')`,
    )
    .all(lead);
  const info = db
    .prepare(
      `UPDATE automation_outbox SET status='CANCELLED' WHERE correlation_id = ? AND status IN ('PENDING','FAILED')`,
    )
    .run(lead);
  console.log(JSON.stringify({ lead, pending_before: pending, cancelled: info.changes }));
}
db.close();
