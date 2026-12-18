import Database from "better-sqlite3";
const db = new Database("data/agent-dev/homestead.sqlite", { readonly: true });
const conv = db
  .prepare(`SELECT id, lead_public_id, updated_at FROM concierge_conversations ORDER BY updated_at DESC LIMIT 1`)
  .get();
const turns = db
  .prepare(
    `SELECT turn_id, user_text, reply_json, created_at FROM concierge_turns
     WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 4`,
  )
  .all(conv.id);
const cards = turns.map((t) => {
  let card = null;
  let when = null;
  try {
    const j = JSON.parse(t.reply_json || "{}");
    card = j.requestCard || null;
    when = card?.when || null;
  } catch {
    /* ignore */
  }
  return {
    turn_id: t.turn_id,
    user: String(t.user_text || "").slice(0, 80),
    requestCard: card,
    when,
  };
});
console.log(JSON.stringify({ conv, cards }, null, 2));
