const Database = require("better-sqlite3");
const db = new Database("/app/data/homestead.sqlite");

const cols = db.prepare("PRAGMA table_info(service_requests)").all().map((c) => c.name);
console.log("has_conversation_id=" + (cols.includes("conversation_id") ? 1 : 0));
if (!cols.includes("conversation_id")) {
  db.exec(`ALTER TABLE service_requests ADD COLUMN conversation_id TEXT NOT NULL DEFAULT ''`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_requests_conversation ON service_requests (conversation_id)`);
  console.log("ADDED_conversation_id=1");
}

const leads = ["HS-2026-000142", "HS-2026-000143"];
const now = new Date().toISOString();
for (const lead of leads) {
  const sr = db
    .prepare(`SELECT public_id, is_test, status, name, conversation_id FROM service_requests WHERE public_id = ?`)
    .get(lead);
  const appts = db
    .prepare(
      `SELECT appointment_id, status, date, start_time FROM revenue_appointments WHERE lead_id = ?`,
    )
    .all(lead);
  const open = appts.filter((a) => !["CANCELLED", "NO_SHOW"].includes(a.status));
  if (open.length) {
    db.prepare(
      `UPDATE revenue_appointments SET status='CANCELLED', updated_at=? WHERE lead_id=? AND status NOT IN ('CANCELLED','NO_SHOW')`,
    ).run(now, lead);
  }
  if (sr && sr.status !== "CANCELLED") {
    db.prepare(`UPDATE service_requests SET status='CANCELLED', updated_at=? WHERE public_id=?`).run(
      now,
      lead,
    );
  }
  // Mark smoke rows as test after the fact for ops clarity (does not unsend Telegram).
  if (sr && Number(sr.is_test) !== 1) {
    db.prepare(`UPDATE service_requests SET is_test=1 WHERE public_id=?`).run(lead);
  }
  const outbox = db
    .prepare(
      `SELECT event_type, status, correlation_id FROM automation_outbox WHERE correlation_id = ? ORDER BY rowid DESC LIMIT 5`,
    )
    .all(lead);
  console.log(
    JSON.stringify({
      lead,
      before: sr,
      appts,
      open_after: db
        .prepare(
          `SELECT appointment_id,status FROM revenue_appointments WHERE lead_id=? AND status NOT IN ('CANCELLED','NO_SHOW')`,
        )
        .all(lead),
      sr_after: db
        .prepare(`SELECT public_id,is_test,status FROM service_requests WHERE public_id=?`)
        .get(lead),
      outbox,
    }),
  );
}

const pins = db
  .prepare(
    `SELECT COALESCE(engine,'(empty)') e, COALESCE(agent_version,'(empty)') a, COUNT(*) c
     FROM concierge_conversations GROUP BY 1,2`,
  )
  .all();
console.log("pin_dist=" + JSON.stringify(pins));
db.close();
