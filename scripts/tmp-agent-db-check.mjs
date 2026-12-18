import Database from "better-sqlite3";
const db = new Database("data/agent-dev/homestead.sqlite", { readonly: true });
console.log(
  "sr",
  db
    .prepare(
      "SELECT public_id, conversation_id, service, substr(message,1,80) AS m FROM service_requests ORDER BY id DESC LIMIT 3",
    )
    .all(),
);
console.log(
  "turns",
  db
    .prepare(
      "SELECT turn_id, substr(user_text,1,40) AS u, status, json_extract(reply_json,'$.modelCalled') AS mc FROM concierge_turns ORDER BY created_at DESC LIMIT 6",
    )
    .all(),
);
