const Database = require("better-sqlite3");
const db = new Database("/app/data/homestead.sqlite");
const cols = db.prepare("PRAGMA table_info(revenue_appointments)").all().map((c) => c.name);
console.log("cols", cols.join(","));
const rows = db.prepare("SELECT * FROM revenue_appointments ORDER BY rowid DESC LIMIT 5").all();
for (const r of rows) {
  console.log({
    public_id: r.public_id || r.id,
    status: r.status,
    request: r.request_id || r.request_public_id || r.service_request_id || r.lead_id,
    start: r.scheduled_start || r.start_at || r.starts_at,
  });
}
const now = new Date().toISOString();
const idCol = cols.includes("public_id") ? "public_id" : "id";
const reqCol = ["request_id", "request_public_id", "service_request_id", "lead_id"].find((c) =>
  cols.includes(c),
);
if (reqCol) {
  const info = db
    .prepare(`UPDATE revenue_appointments SET status = 'CANCELLED' WHERE ${reqCol} = ? AND status NOT IN ('CANCELLED','COMPLETED')`)
    .run("HS-2026-000129");
  console.log("cancelled_by_request", info.changes);
}
const info2 = db
  .prepare(`UPDATE revenue_appointments SET status = 'CANCELLED' WHERE ${idCol} = ?`)
  .run("HA-618faf55");
console.log("cancelled_by_ha", info2.changes);
