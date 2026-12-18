const Database = require("better-sqlite3");
const db = new Database("/app/data/homestead.sqlite", { readonly: true });
const cols = db
  .prepare("PRAGMA table_info(service_requests)")
  .all()
  .map((c) => c.name)
  .filter((n) => /telegram|notif/i.test(n));
console.log("cols=" + cols.join(","));
console.log(
  "outbox=" +
    JSON.stringify(
      db
        .prepare(
          "SELECT event_id,status,last_error,attempts,delivered_at FROM automation_outbox WHERE correlation_id = ?",
        )
        .all("HS-2026-000148"),
    ),
);
console.log(
  "sr=" +
    JSON.stringify(
      db.prepare("SELECT public_id,status,name FROM service_requests WHERE public_id = ?").get("HS-2026-000148"),
    ),
);
