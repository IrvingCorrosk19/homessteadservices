import Database from "better-sqlite3";
const db = new Database("data/agent-dev/homestead.sqlite", { readonly: true });
const rows = db
  .prepare(
    "SELECT public_id, service, status, phone, substr(message,1,260) AS msg FROM service_requests WHERE public_id IN ('HS-2026-000016','HS-2026-000017') ORDER BY created_at",
  )
  .all();
const phoneCount = db
  .prepare(
    "SELECT public_id, service, status FROM service_requests WHERE phone LIKE '%9901%' ORDER BY created_at",
  )
  .all();
console.log(JSON.stringify({ rows, phoneCount }, null, 2));
