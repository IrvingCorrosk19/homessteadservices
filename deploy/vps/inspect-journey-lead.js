const Database = require("better-sqlite3");
const lead = process.argv[2] || "HS-2026-000136";
const db = new Database("/app/data/homestead.sqlite", { readonly: true });
const tables = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table'")
  .all()
  .map((r) => r.name);
console.log(
  "TABLES",
  tables.filter((t) => /request|appoint|outbox|push|service/i.test(t)).join(","),
);
const srCols = db.prepare("PRAGMA table_info(service_requests)").all().map((c) => c.name);
console.log("SR_COLS", srCols.join(","));
const sr = db.prepare("SELECT * FROM service_requests WHERE public_id=?").get(lead);
console.log(
  "SR",
  JSON.stringify(
    sr && {
      public_id: sr.public_id,
      status: sr.status,
      phone: sr.phone,
      service: sr.service,
      address: sr.address || sr.zone || sr.location_text,
    },
  ),
);
const apCols = db.prepare("PRAGMA table_info(appointments)").all().map((c) => c.name);
console.log("AP_COLS", apCols.join(","));
let ap = [];
for (const sql of [
  "SELECT * FROM appointments WHERE request_public_id=? ORDER BY rowid DESC LIMIT 5",
  "SELECT a.* FROM appointments a JOIN service_requests s ON s.id=a.service_request_id WHERE s.public_id=? ORDER BY a.rowid DESC LIMIT 5",
  "SELECT * FROM appointments WHERE notes LIKE ? OR customer_name LIKE ? ORDER BY rowid DESC LIMIT 5",
]) {
  try {
    ap = sql.includes("LIKE") ? db.prepare(sql).all("%" + lead + "%", "%Journey%") : db.prepare(sql).all(lead);
    if (ap.length) break;
  } catch (_) {}
}
console.log("APPTS", JSON.stringify(ap).slice(0, 2000));
for (const t of tables.filter((x) => /outbox/i.test(x))) {
  try {
    const rows = db.prepare("SELECT * FROM " + t + " ORDER BY rowid DESC LIMIT 30").all();
    const hit = rows.filter((r) => JSON.stringify(r).includes(lead)).slice(0, 6);
    console.log("OUTBOX", t, "hits", hit.length, JSON.stringify(hit).slice(0, 1000));
  } catch (e) {
    console.log("OUTBOX_ERR", t, e.message);
  }
}
