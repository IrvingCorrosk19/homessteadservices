import Database from "better-sqlite3";
import { writeFileSync } from "fs";
const db = new Database("data/agent-dev/homestead.sqlite", { readonly: true });
const t = db
  .prepare(
    `SELECT reply_json FROM concierge_turns WHERE conversation_id = ? AND user_text LIKE 'Me sirve%'`,
  )
  .get("7b39c04b-d982-4cb5-af75-23ae4d543e71");
writeFileSync("tmp-book-turn.json", t.reply_json || "{}");
console.log("wrote", (t.reply_json || "").length);
db.close();
