import Database from "better-sqlite3";
const ids = process.argv.slice(2);
const db = new Database("data/agent-dev/homestead.sqlite", { readonly: true });
const rows = db
  .prepare(
    `SELECT event_id, event_type, status, attempts, idempotency_key, created_at, delivered_at, last_error,
            substr(payload_json, 1, 240) AS payload_head
     FROM control_push_outbox
     ORDER BY created_at DESC LIMIT 30`,
  )
  .all()
  .filter((r) => !ids.length || ids.some((id) => r.payload_head.includes(id) || r.idempotency_key?.includes(id)));
console.log(JSON.stringify(rows, null, 2));
