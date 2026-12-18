const Database = require("better-sqlite3");
const db = new Database("/app/data/homestead.sqlite", { readonly: true });
const hs = db
  .prepare(
    `SELECT public_id, service, status, is_test, created_at, substr(message,1,80) AS m
     FROM service_requests ORDER BY id DESC LIMIT 12`,
  )
  .all();
console.log("HS", JSON.stringify(hs, null, 2));
try {
  const push = db
    .prepare(
      `SELECT event_type, status, correlation_id, substr(idempotency_key,1,90) AS k, created_at, substr(COALESCE(last_error,''),1,80) AS err
       FROM control_push_outbox ORDER BY created_at DESC LIMIT 12`,
    )
    .all();
  console.log("PUSH", JSON.stringify(push, null, 2));
} catch (e) {
  console.log("PUSH_ERR", e.message);
}
try {
  const conv = db
    .prepare(
      `SELECT id, substr(id,1,12) AS short, updated_at, substr(COALESCE(state_json,''),1,120) AS st
       FROM concierge_conversations ORDER BY updated_at DESC LIMIT 5`,
    )
    .all();
  console.log("CONV", JSON.stringify(conv, null, 2));
} catch (e) {
  console.log("CONV_ERR", e.message);
}
