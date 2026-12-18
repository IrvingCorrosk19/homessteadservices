#!/bin/sh
set -eu
# Ensure additive columns exist (idempotent)
docker exec -w /app homestead_web node <<'NODE'
const Database = require("better-sqlite3");
const db = new Database("/app/data/homestead.sqlite");
const cols = db.prepare("PRAGMA table_info(service_requests)").all().map((c) => c.name);
console.log("sr_cols_has_conversation_id=" + (cols.includes("conversation_id") ? 1 : 0));
if (!cols.includes("conversation_id")) {
  db.exec("ALTER TABLE service_requests ADD COLUMN conversation_id TEXT NOT NULL DEFAULT ''");
  db.exec("CREATE INDEX IF NOT EXISTS idx_requests_conversation ON service_requests (conversation_id)");
  console.log("ADDED_conversation_id");
}
const ccols = db.prepare("PRAGMA table_info(concierge_conversations)").all().map((c) => c.name);
console.log("conv_has_agent_version=" + (ccols.includes("agent_version") ? 1 : 0));
const row = db.prepare("SELECT public_id,is_test,status,name FROM service_requests WHERE public_id='HS-2026-000142'").get();
console.log("lead142=" + JSON.stringify(row));
const ap = db.prepare("SELECT appointment_id,status,date,start_time FROM revenue_appointments WHERE lead_id='HS-2026-000142'").all();
console.log("appts142=" + JSON.stringify(ap));
db.close();
NODE

# Cancel leftover smoke appointment + request via SQL status (targeted IDs only)
docker exec -w /app homestead_web node <<'NODE'
const Database = require("better-sqlite3");
const db = new Database("/app/data/homestead.sqlite");
const lead = "HS-2026-000142";
const now = new Date().toISOString();
const info1 = db.prepare("UPDATE revenue_appointments SET status='CANCELLED', updated_at=? WHERE lead_id=? AND status NOT IN ('CANCELLED','NO_SHOW')").run(now, lead);
const info2 = db.prepare("UPDATE service_requests SET status='CANCELLED', updated_at=? WHERE public_id=? AND status != 'CANCELLED'").run(now, lead);
console.log(JSON.stringify({ cancelled_appts: info1.changes, cancelled_req: info2.changes }));
const open = db.prepare("SELECT appointment_id,status FROM revenue_appointments WHERE lead_id=? AND status NOT IN ('CANCELLED','NO_SHOW')").all(lead);
console.log("open_left=" + JSON.stringify(open));
db.close();
NODE
