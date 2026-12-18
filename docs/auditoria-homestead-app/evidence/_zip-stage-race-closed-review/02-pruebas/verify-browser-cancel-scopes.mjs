/**
 * Browser-equivalent cancel scopes via /api/concierge/chat (same origin as widget).
 * A) cancel appointment only — one prepare + one "sí"
 * B) cancel request — one prepare + one "sí"
 * Verifies DB + requestCard.when after A.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";

const base = process.env.CONCIERGE_BASE_URL || "http://127.0.0.1:3095";
const OUT =
  process.env.OUT_DIR || "docs/auditoria-homestead-app/evidence/browser-e2e-widget-remote";
const dataDir = process.env.DATA_DIR || "data/agent-dev";
mkdirSync(OUT, { recursive: true });

let cookie = "";
const transcript = [];
const results = [];
function record(name, ok, detail) {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${detail}`);
}

async function say(text) {
  const res = await fetch(`${base}/api/concierge/chat`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
      origin: base.replace(/\/$/, ""),
    },
    body: JSON.stringify({ message: text }),
  });
  const set = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  for (const c of set) {
    const [pair] = c.split(";");
    if (pair.startsWith("hs_cid=")) cookie = pair;
  }
  const json = await res.json().catch(() => ({}));
  const row = { user: text, reply: json.reply || json.error || "", requestCard: json.requestCard || null };
  transcript.push(row);
  console.log("USER:", text);
  console.log("ASSISTANT:", String(row.reply).slice(0, 200));
  if (row.requestCard) console.log("CARD:", JSON.stringify(row.requestCard));
  return row;
}

const phone = `6533${String(Date.now()).slice(-4)}`;
await say("Hola, tengo una fuga en el lavamanos");
await say(`Soy Bruno Cancel, teléfono ${phone}, vivo en El Cangrejo casa`);
await say("¿Qué horarios tienen disponibles?");
const last = transcript[transcript.length - 1]?.reply || "";
const pick = /2:00\s*p/i.test(last)
  ? "Me sirve 2:00 p. m."
  : /10:00/.test(last)
    ? "Me sirve 10:00 a. m."
    : "Me sirve la opción 1";
const booked = await say(pick);
const cid = cookie.replace(/^hs_cid=/, "").split(";")[0];
const db = new Database(join(dataDir, "homestead.sqlite"));
const conv = db.prepare(`SELECT state_json, lead_public_id FROM concierge_conversations WHERE id = ?`).get(cid);
let state = {};
try {
  state = JSON.parse(conv?.state_json || "{}");
} catch {
  state = {};
}
const leadId = state.activeLeadId || conv?.lead_public_id || "";
const apptId = state.appointmentId || "";
record("booked", Boolean(apptId), `lead=${leadId} appt=${apptId} card.when=${booked.requestCard?.when || ""}`);

await say("Quiero cancelar solo la cita, no la solicitud");
const prepA = await say("sí");
// Count how many assistant turns asked for cancel confirmation after first sí
const confirmAsks = transcript.filter((t) =>
  /confirmas que cancelo|responde\s+"sí"/i.test(t.reply || ""),
).length;
const appt = apptId
  ? db.prepare(`SELECT status FROM revenue_appointments WHERE appointment_id = ?`).get(apptId)
  : null;
const req = leadId
  ? db.prepare(`SELECT status FROM service_requests WHERE public_id = ?`).get(leadId)
  : null;
const cardA = prepA.requestCard;
record(
  "A_one_confirm_cancels_appt",
  /CANCELLED/i.test(String(appt?.status || "")) && !/CANCELLED/i.test(String(req?.status || "")),
  `appt=${appt?.status} req=${req?.status} confirmAsks=${confirmAsks}`,
);
record(
  "A_card_when_cleared",
  cardA && cardA.status === "open" && !cardA.when,
  `status=${cardA?.status} when=${cardA?.when || ""} preferredWhen=${cardA?.preferredWhen || ""}`,
);

// B) New conversation for request cancel
cookie = "";
const phoneB = `6534${String(Date.now()).slice(-4)}`;
await say("Hola, necesito electricidad: un tomacorriente no funciona");
await say(`Soy Bruno Req, teléfono ${phoneB}, estoy en El Cangrejo`);
await say("Por ahora solo registra la solicitud, todavía no agendo");
await say("Cancela la solicitud completa por favor");
const confB = await say("sí");
const cidB = cookie.replace(/^hs_cid=/, "").split(";")[0];
const convB = db.prepare(`SELECT state_json, lead_public_id FROM concierge_conversations WHERE id = ?`).get(cidB);
let stateB = {};
try {
  stateB = JSON.parse(convB?.state_json || "{}");
} catch {
  stateB = {};
}
const leadB = stateB.activeLeadId || convB?.lead_public_id || "";
// After cancel activeLeadId may clear — use lastCancelled or search by phone
const reqB =
  db
    .prepare(
      `SELECT public_id, status FROM service_requests WHERE phone LIKE ? ORDER BY rowid DESC LIMIT 1`,
    )
    .get(`%${phoneB.slice(-4)}%`) ||
  (leadB ? db.prepare(`SELECT public_id, status FROM service_requests WHERE public_id = ?`).get(leadB) : null);
record(
  "B_request_cancelled",
  /CANCELLED/i.test(String(reqB?.status || "")),
  `lead=${reqB?.public_id || leadB} status=${reqB?.status} reply=${String(confB.reply).slice(0, 80)}`,
);
db.close();

const payload = { ok: results.every((r) => r.ok), results, transcript, cid, cidB };
writeFileSync(join(OUT, "verify-browser-cancel-scopes.json"), JSON.stringify(payload, null, 2));
console.log(JSON.stringify({ ok: payload.ok, failed: results.filter((r) => !r.ok).map((r) => r.name) }, null, 2));
process.exit(payload.ok ? 0 : 1);
