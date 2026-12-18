import Database from "better-sqlite3";
import { createHash } from "node:crypto";

const db = new Database("data/agent-dev/homestead.sqlite");
const token = `sim-device-${"x".repeat(40)}-browser-e2e`;
const hash = createHash("sha256").update(token).digest("hex");
const now = new Date().toISOString();
db.prepare(
  `INSERT INTO control_push_devices
    (token_hash, token, subject_id, platform, env, session_nonce, created_at, updated_at, last_seen_at, revoked_at)
   VALUES (?, ?, 'op:2', 'android', 'production', 'sim-browser-e2e', ?, ?, ?, NULL)
   ON CONFLICT(token_hash) DO UPDATE SET
     token=excluded.token, subject_id=excluded.subject_id, env=excluded.env,
     updated_at=excluded.updated_at, last_seen_at=excluded.last_seen_at, revoked_at=NULL`,
).run(hash, token, now, now, now);
console.log(JSON.stringify({ ok: true, tokenHash: hash.slice(0, 12), subjectId: "op:2" }));
