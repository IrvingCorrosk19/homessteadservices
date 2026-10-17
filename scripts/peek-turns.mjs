import Database from "better-sqlite3";
const db = new Database("data/agent-dev/homestead.sqlite", { readonly: true });
const cid = process.argv[2] || "845f7631";
const cols = db.prepare("PRAGMA table_info(concierge_turns)").all().map((c) => c.name);
console.log("cols", cols.join(","));
const rows = db
  .prepare(
    `SELECT * FROM concierge_turns WHERE conversation_id LIKE ? ORDER BY created_at DESC LIMIT 8`,
  )
  .all(`%${cid}%`);
for (const r of rows) {
  const slim = { ...r };
  for (const k of Object.keys(slim)) {
    if (typeof slim[k] === "string" && slim[k].length > 400) slim[k] = slim[k].slice(0, 400) + "…";
  }
  console.log(JSON.stringify(slim, null, 2));
  console.log("---");
}
