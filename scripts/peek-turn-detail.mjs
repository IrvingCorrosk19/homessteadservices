import Database from "better-sqlite3";
const db = new Database("data/agent-dev/homestead.sqlite", { readonly: true });
const row = db
  .prepare(`SELECT * FROM concierge_turns WHERE conversation_id LIKE ? ORDER BY created_at DESC LIMIT 1`)
  .get("%845f7631%");
console.log(JSON.stringify({ user_text: row.user_text, reply_json: JSON.parse(row.reply_json) }, null, 2));
