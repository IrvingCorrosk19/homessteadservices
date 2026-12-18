const Database = require("better-sqlite3");
const fs = require("fs");
const hash = String(process.env.DEVICE_TOKEN_HASH || fs.readFileSync("/tmp/device-hash.txt", "utf8")).trim().toLowerCase();
const db = new Database("/app/data/homestead.sqlite");
const row = db
  .prepare(
    `SELECT substr(token_hash,1,12) AS prefix, subject_id, env,
            CASE WHEN revoked_at IS NULL THEN 0 ELSE 1 END AS revoked,
            updated_at, last_seen_at
     FROM control_push_devices WHERE lower(token_hash) = ?`,
  )
  .get(hash);
if (!row) {
  console.log(JSON.stringify({ ok: false, error: "missing", hashPrefix: hash.slice(0, 12) }));
  process.exit(1);
}
const now = new Date().toISOString();
db.prepare(`UPDATE control_push_devices SET last_seen_at = ?, updated_at = ? WHERE lower(token_hash) = ?`).run(
  now,
  now,
  hash,
);
const others = db
  .prepare(
    `SELECT count(*) AS n FROM control_push_devices
     WHERE subject_id = ? AND revoked_at IS NULL AND env = 'production' AND lower(token_hash) != ?`,
  )
  .get(row.subject_id, hash).n;
console.log(JSON.stringify({ ok: true, ...row, otherActiveTokens: others, touched: now }));
