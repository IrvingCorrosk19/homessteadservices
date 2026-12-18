import Database from "better-sqlite3";
const db = new Database("data/agent-dev/homestead.sqlite", { readonly: true });
const cid = "7b39c04b-d982-4cb5-af75-23ae4d543e71";
const turns = db
  .prepare(
    `SELECT turn_id, status, user_text, reply_json, created_at FROM concierge_turns
     WHERE conversation_id = ? ORDER BY created_at`,
  )
  .all(cid);
for (const t of turns) {
  console.log("\n====", t.created_at, "====");
  console.log("USER:", t.user_text);
  console.log("status:", t.status, "reply_len:", (t.reply_json || "").length);
  try {
    const p = JSON.parse(t.reply_json || "{}");
    console.log(
      JSON.stringify(
        {
          reply: String(p.reply || "").slice(0, 300),
          error: p.error,
          status: p.status,
          leadId: p.leadId,
          requestCard: p.requestCard,
          tools: p.agentTrace?.toolsExecuted || p.toolsExecuted,
          exception: p.agentTrace?.exception,
          modelCalled: p.modelCalled ?? p.agentTrace?.modelCalled,
        },
        null,
        2,
      ),
    );
  } catch (e) {
    console.log("parse fail", e.message, (t.reply_json || "").slice(0, 200));
  }
}
// Also check if inject file existed historically - list data dir
import { existsSync, readdirSync } from "fs";
console.log("inject exists", existsSync("data/agent-dev/.concierge-test-inject"));
console.log(
  "agent-dev dots",
  readdirSync("data/agent-dev", { withFileTypes: true })
    .filter((d) => d.name.startsWith("."))
    .map((d) => d.name),
);
db.close();
