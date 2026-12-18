/**
 * Short browser-equivalent smoke (same /api/concierge/chat as widget) after race fix.
 * Verifies offer → Me sirve → card when matches DB; then concurrent is covered by verify-busy-slot-race.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";

const base = process.env.CONCIERGE_BASE_URL || "http://127.0.0.1:3095";
const OUT =
  process.env.OUT_DIR || "docs/auditoria-homestead-app/evidence/browser-e2e-widget-remote";
mkdirSync(OUT, { recursive: true });
const dataDir = process.env.DATA_DIR || "data/agent-dev";
const dbPath = join(dataDir, "homestead.sqlite");

let cookieHeader = "";
const transcript = [];

async function say(text) {
  const res = await fetch(`${base}/api/concierge/chat`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(cookieHeader ? { cookie: cookieHeader } : {}),
      origin: base.replace(/\/$/, ""),
    },
    body: JSON.stringify({ message: text }),
  });
  const set = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  for (const c of set) {
    const [pair] = c.split(";");
    if (pair.startsWith("hs_cid=")) cookieHeader = pair;
  }
  const json = await res.json().catch(() => ({}));
  const row = {
    user: text,
    status: res.status,
    reply: json.reply || json.error || "",
    requestCard: json.requestCard || null,
    conversationId: json.conversationId || "",
  };
  transcript.push(row);
  console.log("USER:", text);
  console.log("ASSISTANT:", String(row.reply).slice(0, 220));
  if (row.requestCard) console.log("CARD:", JSON.stringify(row.requestCard));
  return row;
}

const phone = `6555${String(Date.now()).slice(-4)}`;
const steps = [
  "Hola, tengo una fuga en el fregadero de la cocina",
  `Soy Laura Smoke, mi teléfono es ${phone}, estoy en Costa del Este apto 5A`,
  "¿Qué horarios tienen disponibles mañana o hoy?",
];

for (const s of steps) {
  await say(s);
  await new Promise((r) => setTimeout(r, 800));
}

// Pick a spoken afternoon slot if offered, else ordinal.
const last = transcript[transcript.length - 1]?.reply || "";
const pick =
  /2:00\s*p\.?\s*m/i.test(last) || /14:00/.test(last)
    ? "Me sirve 2:00 p. m."
    : /10:00/.test(last) || /10:00\s*a\.?\s*m/i.test(last)
      ? "Me sirve 10:00 a. m."
      : "Me sirve la opción 1";
const book = await say(pick);

const cid = cookieHeader.replace(/^hs_cid=/, "").split(";")[0];
const db = new Database(dbPath, { readonly: true });
const conv = db.prepare(`SELECT id, lead_public_id, state_json FROM concierge_conversations WHERE id = ?`).get(cid);
let state = {};
try {
  state = JSON.parse(conv?.state_json || "{}");
} catch {
  state = {};
}
const apptId = state.appointmentId || "";
const appt = apptId
  ? db
      .prepare(
        `SELECT appointment_id, date, start_time, status FROM revenue_appointments WHERE appointment_id = ?`,
      )
      .get(apptId)
  : null;
db.close();

const cardWhen = book.requestCard?.when || "";
const dbWhen = appt ? `${appt.date} ${appt.start_time}` : "";
const ok =
  Boolean(appt) &&
  ["CONFIRMED", "RESCHEDULED"].includes(appt.status) &&
  cardWhen.includes(appt.start_time) &&
  Boolean(book.reply);

const payload = {
  ok,
  cookie: cookieHeader,
  conversationId: cid,
  pick,
  appt,
  cardWhen,
  dbWhen,
  transcript,
};
writeFileSync(join(OUT, "verify-smoke-slot-path.json"), JSON.stringify(payload, null, 2));
console.log(JSON.stringify({ ok, appt, cardWhen, dbWhen, out: join(OUT, "verify-smoke-slot-path.json") }, null, 2));
process.exit(ok ? 0 : 1);
