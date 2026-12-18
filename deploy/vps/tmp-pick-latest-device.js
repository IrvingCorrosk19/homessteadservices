const Database = require("better-sqlite3");
const fs = require("fs");
const db = new Database("/app/data/homestead.sqlite");
const rows = db
  .prepare(
    `SELECT token_hash, substr(token_hash,1,12) AS p, last_seen_at, revoked_at
     FROM control_push_devices
     WHERE subject_id = 'op:2' AND env = 'production'
     ORDER BY last_seen_at DESC LIMIT 5`,
  )
  .all();
console.log(
  "candidates=" +
    JSON.stringify(rows.map((x) => ({ p: x.p, last: x.last_seen_at, rev: Boolean(x.revoked_at) }))),
);
const top = rows.find((x) => !x.revoked_at) || rows[0];
if (!top) {
  console.log(JSON.stringify({ ok: false, error: "none" }));
  process.exit(1);
}
fs.writeFileSync("/tmp/device-hash.txt", String(top.token_hash).toLowerCase());
console.log(JSON.stringify({ ok: true, selected: top.p, last: top.last_seen_at }));
