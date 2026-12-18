import Database from "better-sqlite3";
const db = new Database("data/agent-dev/homestead.sqlite", { readonly: true });
const lead = "HS-2026-000077";
const sr = db.prepare(`SELECT public_id, status, message, facts_json FROM service_requests WHERE public_id = ?`).get(lead);
const appts = db
  .prepare(
    `SELECT appointment_id, status, date, start_time, assigned_to, created_at, notes
     FROM revenue_appointments WHERE lead_id = ? ORDER BY created_at`,
  )
  .all(lead);
const conv = db
  .prepare(
    `SELECT id, lead_public_id, state_json FROM concierge_conversations
     WHERE lead_public_id = ? OR state_json LIKE ? ORDER BY rowid DESC LIMIT 3`,
  )
  .all(lead, `%${lead}%`);
console.log("SR", JSON.stringify({ public_id: sr?.public_id, status: sr?.status, message: sr?.message?.slice(0, 400) }, null, 2));
console.log("APPTS", JSON.stringify(appts, null, 2));
for (const c of conv) {
  const st = JSON.parse(c.state_json || "{}");
  console.log(
    "CONV",
    c.id,
    JSON.stringify(
      {
        location: st.location,
        appointmentId: st.appointmentId,
        preferredDate: st.preferredDate,
        preferredTime: st.preferredTime,
        activeLeadId: st.activeLeadId,
        unit: st.facts?.unit,
      },
      null,
      2,
    ),
  );
  const turns = db
    .prepare(
      `SELECT turn_id, status, substr(user_text,1,80) ut, substr(reply_json,1,500) rj, created_at
       FROM concierge_turns WHERE conversation_id = ? ORDER BY created_at`,
    )
    .all(c.id);
  for (const t of turns) {
    let tools = [];
    let reply = "";
    let err = "";
    try {
      const p = JSON.parse(t.rj || "{}");
      reply = String(p.reply || "").slice(0, 220);
      err = String(p.error || "");
      tools = p.agentTrace?.toolsExecuted || p.toolsExecuted || [];
    } catch {
      /* ignore */
    }
    console.log(
      "TURN",
      t.created_at,
      t.status,
      "U:",
      t.ut,
      "| R:",
      reply,
      "| err:",
      err,
      "| tools:",
      JSON.stringify(tools),
    );
  }
}
db.close();
