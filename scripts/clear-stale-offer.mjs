import Database from "better-sqlite3";
const id = process.argv[2] || "845f7631-6463-41c8-965c-565b4f66f4c6";
const db = new Database("data/agent-dev/homestead.sqlite");
const row = db.prepare(`SELECT state_json FROM concierge_conversations WHERE id = ?`).get(id);
if (!row) {
  console.error("missing");
  process.exit(1);
}
const state = JSON.parse(row.state_json || "{}");
state.offeredSlots = [];
state.awaitingSlotSelection = false;
state.lastAvailabilityAt = "";
db.prepare(`UPDATE concierge_conversations SET state_json = ?, updated_at = ? WHERE id = ?`).run(
  JSON.stringify(state),
  new Date().toISOString(),
  id,
);
console.log("cleared offer; appointmentId=", state.appointmentId);
