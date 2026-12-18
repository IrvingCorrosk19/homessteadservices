const Database = require("better-sqlite3");
const id = process.argv[2] || "HS-2026-000129";
const db = new Database("/app/data/homestead.sqlite", { readonly: true });
const hs = db
  .prepare(
    `SELECT public_id, status, is_test, service, substr(message,1,100) m FROM service_requests WHERE public_id = ?`,
  )
  .get(id);
const push = db
  .prepare(
    `SELECT event_type, status, substr(idempotency_key,1,100) AS k, substr(COALESCE(last_error,''),1,60) AS e, created_at
     FROM control_push_outbox WHERE correlation_id = ? ORDER BY created_at`,
  )
  .all(id);
console.log(JSON.stringify({ hs, push }, null, 2));
