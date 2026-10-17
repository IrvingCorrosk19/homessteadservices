import Database from "better-sqlite3";

const conv = process.argv[2] || "845f7631-6463-41c8-965c-565b4f66f4c6";
const db = new Database("data/agent-dev/homestead.sqlite", { readonly: true });

const reqs = db
  .prepare(
    `SELECT public_id, name, phone, status, service, conversation_id, created_at, updated_at,
            substr(message, 1, 200) AS message_head
     FROM service_requests
     WHERE conversation_id = ? OR phone = '+50766778833'
     ORDER BY created_at ASC`,
  )
  .all(conv);

const turns = db
  .prepare(
    `SELECT turn_id, state_version, status, substr(user_text,1,80) AS user_text,
            substr(reply_json,1,220) AS reply_head, created_at, completed_at
     FROM concierge_turns WHERE conversation_id = ?
     ORDER BY created_at DESC LIMIT 5`,
  )
  .all(conv);

const appts = db
  .prepare(
    `SELECT appointment_id, lead_id, date, start_time, status, version
     FROM revenue_appointments
     WHERE lead_id IN (SELECT public_id FROM service_requests WHERE conversation_id = ?)
     ORDER BY created_at ASC`,
  )
  .all(conv);

console.log(JSON.stringify({ requests: reqs, recentTurns: turns, appointments: appts }, null, 2));
