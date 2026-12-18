import Database from "better-sqlite3";

const db = new Database("/app/data/homestead.sqlite", { readonly: true });
const pid = "HS-2026-000026";

const req = db
  .prepare("SELECT public_id, service, substr(message,1,400) AS message, facts_json, created_at FROM service_requests WHERE public_id = ?")
  .get(pid);
console.log("REQUEST", JSON.stringify(req));

const lead = db
  .prepare("SELECT lead_id, service_category, substr(problem_summary,1,400) AS problem, conversation_id FROM revenue_leads WHERE lead_id = ?")
  .get(pid);
console.log("LEAD", JSON.stringify(lead));

const appts = db
  .prepare("SELECT appointment_id, service, date, start_time, status FROM revenue_appointments WHERE lead_id = ?")
  .all(pid);
console.log("APPTS", JSON.stringify(appts));

const outbox = db
  .prepare("SELECT id, event_type, substr(payload_json,1,1500) AS payload FROM automation_outbox WHERE payload_json LIKE ? ORDER BY id DESC LIMIT 1")
  .get(`%${pid}%`);
console.log("OUTBOX", JSON.stringify(outbox));

if (lead?.conversation_id) {
  const conv = db
    .prepare("SELECT conversation_id, lead_public_id, substr(state_json,1,2000) AS state FROM concierge_conversations WHERE conversation_id = ?")
    .get(lead.conversation_id);
  console.log("CONV", JSON.stringify(conv));
}
