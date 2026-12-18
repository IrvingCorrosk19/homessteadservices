const Database = require("better-sqlite3");
const fs = require("fs");
const hash = fs.readFileSync("/tmp/device-hash.txt", "utf8").trim().toLowerCase();
const db = new Database("/app/data/homestead.sqlite");
const before = db
  .prepare(
    `SELECT substr(token_hash,1,12) AS p, revoked_at, subject_id, env
     FROM control_push_devices WHERE lower(token_hash) = ?`,
  )
  .get(hash);
console.log("before=" + JSON.stringify(before || { missing: true }));
if (!before) process.exit(2);
const now = new Date().toISOString();
db.prepare(
  `UPDATE control_push_devices
   SET revoked_at = NULL, updated_at = ?, last_seen_at = ?, subject_id = 'op:2', env = 'production'
   WHERE lower(token_hash) = ?`,
).run(now, now, hash);
const after = db
  .prepare(
    `SELECT substr(token_hash,1,12) AS p, CASE WHEN revoked_at IS NULL THEN 1 ELSE 0 END AS active,
            subject_id, env, last_seen_at
     FROM control_push_devices WHERE lower(token_hash) = ?`,
  )
  .get(hash);
const active = db
  .prepare(
    `SELECT count(*) AS n FROM control_push_devices
     WHERE subject_id = 'op:2' AND revoked_at IS NULL AND env = 'production'`,
  )
  .get().n;
console.log("after=" + JSON.stringify(after) + " active_op2=" + active);
