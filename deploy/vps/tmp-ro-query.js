const Database = require("better-sqlite3");
const db = new Database("/app/data/homestead.sqlite", { readonly: true });
const eng = db
  .prepare(
    `SELECT CASE WHEN engine IS NULL OR engine = '' THEN '(empty)' ELSE engine END AS e, COUNT(*) AS c
     FROM concierge_conversations GROUP BY 1`,
  )
  .all();
console.log("engine_dist=" + JSON.stringify(eng));
const srCols = db.prepare("PRAGMA table_info(service_requests)").all().map((c) => c.name);
console.log("sr_conversation_id_col=" + (srCols.includes("conversation_id") ? 1 : 0));
console.log("sr_count=" + db.prepare("SELECT COUNT(*) AS c FROM service_requests").get().c);
console.log("appt_count=" + db.prepare("SELECT COUNT(*) AS c FROM revenue_appointments").get().c);
