const Database = require("better-sqlite3");
const db = new Database("/app/data/homestead.sqlite", { readonly: true });
for (const id of [
  "30ff26c9-1c0e-45c3-91fe-726948e8d3c7",
  "d3326652-78e1-4d39-8c6c-ef8ba2f15a0b",
]) {
  const row = db.prepare(`SELECT state_json FROM concierge_conversations WHERE id = ?`).get(id);
  const state = JSON.parse(row.state_json || "{}");
  console.log("\n===", id.slice(0, 8), "===");
  console.log({
    service: state.service,
    problem: state.problem,
    name: state.name,
    phone: state.phone,
    location: state.location,
    activeLeadId: state.activeLeadId,
    appointmentId: state.appointmentId,
    pendingAction: state.pendingAction,
    contactStatus: state.contactStatus,
  });
  const msgs = db
    .prepare(
      `SELECT role, substr(content,1,160) c, created_at FROM concierge_messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 12`,
    )
    .all(id)
    .reverse();
  for (const m of msgs) console.log(m.role, m.created_at, m.c);
  const ev = db
    .prepare(
      `SELECT event, created_at FROM concierge_events WHERE conversation_id = ? ORDER BY id DESC LIMIT 20`,
    )
    .all(id)
    .reverse();
  console.log("events", ev.map((e) => e.event).join(" | "));
}
