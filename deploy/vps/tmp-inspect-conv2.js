const Database = require("better-sqlite3");
const db = new Database("/app/data/homestead.sqlite", { readonly: true });
const cols = db.prepare(`PRAGMA table_info(concierge_messages)`).all();
console.log("msg_cols", cols.map((c) => c.name).join(","));
for (const id of [
  "30ff26c9-1c0e-45c3-91fe-726948e8d3c7",
  "d3326652-78e1-4d39-8c6c-ef8ba2f15a0b",
]) {
  const row = db.prepare(`SELECT state_json FROM concierge_conversations WHERE id = ?`).get(id);
  const state = JSON.parse(row.state_json || "{}");
  console.log("\n===", id.slice(0, 8), "===");
  console.log({
    service: state.service,
    problem: (state.problem || "").slice(0, 80),
    name: state.name,
    phone: state.phone,
    location: state.location,
    activeLeadId: state.activeLeadId,
    leadPublicId: state.leadPublicId,
    appointmentId: state.appointmentId,
    pendingAction: state.pendingAction,
    contactStatus: state.contactStatus,
    facts: state.facts ? Object.keys(state.facts).slice(0, 20) : [],
  });
  const msgs = db
    .prepare(
      `SELECT role, substr(COALESCE(body, text, message, ''),1,180) c, created_at
       FROM concierge_messages WHERE conversation_id = ? ORDER BY id ASC LIMIT 30`,
    )
    .all(id);
  // try flexible column
}
// detect message body column
const names = cols.map((c) => c.name);
const bodyCol = ["body", "text", "message", "content"].find((n) => names.includes(n)) || names.find((n) => n !== "id" && n !== "conversation_id" && n !== "role" && n !== "created_at");
console.log("bodyCol", bodyCol);
for (const id of [
  "30ff26c9-1c0e-45c3-91fe-726948e8d3c7",
  "d3326652-78e1-4d39-8c6c-ef8ba2f15a0b",
]) {
  const msgs = db
    .prepare(
      `SELECT role, substr(${bodyCol},1,200) AS c, created_at FROM concierge_messages WHERE conversation_id = ? ORDER BY id ASC`,
    )
    .all(id);
  console.log("\nmsgs", id.slice(0, 8), msgs.length);
  for (const m of msgs) console.log(m.created_at, m.role, m.c);
  const ev = db
    .prepare(`SELECT event, created_at FROM concierge_events WHERE conversation_id = ? ORDER BY id ASC`)
    .all(id);
  console.log("events", ev.map((e) => `${e.created_at}:${e.event}`).join(" | "));
}
