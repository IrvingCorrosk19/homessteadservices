import Database from "better-sqlite3";
const db = new Database("data/agent-dev/homestead.sqlite", { readonly: true });
const hs = db
  .prepare(`SELECT public_id,service,status,message FROM service_requests WHERE public_id LIKE 'HS-2026-00001%' ORDER BY created_at DESC LIMIT 5`)
  .all();
const appts = db
  .prepare(
    `SELECT appointment_id, lead_id, date, start_time, status, assigned_to, version
     FROM revenue_appointments WHERE lead_id LIKE 'HS-2026-00001%' ORDER BY created_at DESC LIMIT 10`,
  )
  .all();
console.log(JSON.stringify({ hs, appts }, null, 2));
