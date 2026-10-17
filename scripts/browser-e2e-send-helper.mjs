/** Append one turn to the live transcript file after reading latest HS/appt from DB by phone. */
import { appendFileSync, writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import Database from "better-sqlite3";

const OUT = "docs/auditoria-homestead-app/evidence/browser-e2e-widget-remote";
mkdirSync(`${OUT}/TRANSCRIPCIONES`, { recursive: true });
const path = `${OUT}/TRANSCRIPCIONES/browser-full.json`;
const phoneHint = process.argv[2] || "6677-8833";
const step = process.argv[3] || "";
const user = process.argv[4] || "";
const assistant = process.argv[5] || "";

const db = new Database("data/agent-dev/homestead.sqlite", { readonly: true });
const hs = db
  .prepare(
    `SELECT public_id, status, service, conversation_id, phone FROM service_requests
     WHERE phone LIKE ? ORDER BY created_at DESC LIMIT 1`,
  )
  .get(`%${phoneHint.replace(/-/g, "")}%`) ||
  db
    .prepare(
      `SELECT public_id, status, service, conversation_id, phone FROM service_requests
       WHERE phone LIKE ? ORDER BY created_at DESC LIMIT 1`,
    )
    .get(`%8833%`);

let appt = null;
if (hs) {
  appt = db
    .prepare(
      `SELECT appointment_id, date, start_time, status, assigned_to, version FROM revenue_appointments
       WHERE lead_id = ? ORDER BY created_at DESC LIMIT 1`,
    )
    .get(hs.public_id);
}

const entry = {
  at: new Date().toISOString(),
  step,
  user,
  assistant,
  hs: hs || null,
  appointment: appt || null,
};
const list = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : [];
list.push(entry);
writeFileSync(path, JSON.stringify(list, null, 2));
console.log(JSON.stringify(entry, null, 2));
