import Database from "better-sqlite3";
const db = new Database("data/agent-dev/homestead.sqlite", { readonly: true });
console.log(db.prepare("SELECT public_id, conversation_id, service FROM service_requests ORDER BY id DESC LIMIT 2").all());
