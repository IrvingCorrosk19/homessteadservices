import Database from "better-sqlite3";
const db = new Database("data/agent-dev/homestead.sqlite", { readonly: true });
const id = process.argv[2] || "HS-2026-000013";
const rows = db
  .prepare(
    `SELECT event_id, event_type, status, attempts, last_error, next_attempt_at, delivered_at, idempotency_key, payload_json
     FROM control_push_outbox WHERE payload_json LIKE ? ORDER BY created_at DESC`,
  )
  .all(`%${id}%`);
for (const r of rows) {
  const p = JSON.parse(r.payload_json || "{}");
  console.log(
    JSON.stringify(
      {
        event_id: r.event_id,
        event_type: r.event_type,
        status: r.status,
        attempts: r.attempts,
        last_error: r.last_error,
        next_attempt_at: r.next_attempt_at,
        delivered_at: r.delivered_at,
        idempotency_key: r.idempotency_key,
        subjectId: p.subjectId || p.subject_id,
        title: p.title,
      },
      null,
      2,
    ),
  );
}
// recent turns
const turns = db
  .prepare(
    `SELECT name FROM sqlite_master WHERE type='table' AND name LIKE '%turn%' OR name LIKE '%agent%'`,
  )
  .all();
console.log("tables", turns);