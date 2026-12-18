/**
 * API cancel scopes via /api/concierge/chat (fetch; not browser UI).
 * A) cancel appointment only — one prepare + one "sí"
 * B) cancel request — one prepare + one "sí"
 * Verifies DB + requestCard.when after A.
 *
 * Slot selection: parse offered slots and echo an unequivocal date+time
 * that appears in the offer. Never guess 14:00 / "opción 1".
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

// Resolve better-sqlite3 from app root when script is copied to /tmp in the image.
const require = createRequire(
  process.env.VERIFY_REQUIRE_FROM || join(dirname(fileURLToPath(import.meta.url)), "../package.json"),
);
const Database = require("better-sqlite3");

const base = process.env.CONCIERGE_BASE_URL || "http://127.0.0.1:3095";
const OUT =
  process.env.OUT_DIR || "docs/auditoria-homestead-app/evidence/browser-e2e-widget-remote";
const dataDir = process.env.DATA_DIR || "data/agent-dev";
/** When set, DB reads go through `docker exec <name> node …` (isolated image). */
const dockerDb = (process.env.VERIFY_DOCKER_DB || "").trim();
mkdirSync(OUT, { recursive: true });

const MONTHS = {
  enero: 1,
  ene: 1,
  febrero: 2,
  feb: 2,
  marzo: 3,
  mar: 3,
  abril: 4,
  abr: 4,
  mayo: 5,
  may: 5,
  junio: 6,
  jun: 6,
  julio: 7,
  jul: 7,
  agosto: 8,
  ago: 8,
  septiembre: 9,
  setiembre: 9,
  sep: 9,
  octubre: 10,
  oct: 10,
  noviembre: 11,
  nov: 11,
  diciembre: 12,
  dic: 12,
};

const MONTH_FULL = {
  1: "enero",
  2: "febrero",
  3: "marzo",
  4: "abril",
  5: "mayo",
  6: "junio",
  7: "julio",
  8: "agosto",
  9: "septiembre",
  10: "octubre",
  11: "noviembre",
  12: "diciembre",
};

/**
 * Parse Spanish offer lines into concrete slots.
 * Supports:
 * - "Lunes, 19 de octubre, a las 6:00 p. m."
 * - "lunes, 19 oct, 8:00 a. m." (legacy abbreviated)
 */
function parseOfferedSlots(text) {
  const slots = [];
  const patterns = [
    /\b(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)\s*,?\s*(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\s*,?\s*a\s+las\s+(\d{1,2}):(\d{2})\s*([ap])\.?\s*m\.?/gi,
    /\b(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)\s*,?\s*(\d{1,2})\s+(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\s*,?\s*(\d{1,2}):(\d{2})\s*([ap])\.?\s*m\.?/gi,
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(text || ""))) {
      const weekday = m[1];
      const day = Number(m[2]);
      const monthName = m[3].toLowerCase();
      const hour12 = Number(m[4]);
      const minute = m[5];
      const ampm = m[6].toLowerCase();
      let hour24 = hour12 % 12;
      if (ampm === "p") hour24 += 12;
      const month = MONTHS[monthName];
      if (!month) continue;
      const year = new Date().getFullYear();
      const isoDate = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const isoTime = `${String(hour24).padStart(2, "0")}:${minute}`;
      const displayAmpm = ampm === "p" ? "p. m." : "a. m.";
      const monthFull = MONTH_FULL[month];
      // Echo weekday + calendar day + clock — unambiguous, from the offer itself.
      const pickPhrase = `Me sirve el ${weekday} ${day} de ${monthFull} a las ${hour12}:${minute} ${displayAmpm}`;
      const key = `${isoDate} ${isoTime}`;
      if (slots.some((s) => s.when === key)) continue;
      slots.push({
        weekday,
        day,
        monthName: monthFull,
        isoDate,
        isoTime,
        when: key,
        pickPhrase,
        raw: m[0],
      });
    }
  }
  return slots;
}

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
  console.log("ASSISTANT:", String(row.reply).slice(0, 220));
  if (row.requestCard) console.log("CARD:", JSON.stringify(row.requestCard));
  return row;
}

function dbQuery(sql, params = []) {
  if (dockerDb) {
    const payload = JSON.stringify({ sql, params });
    const script = `
const Database=require("better-sqlite3");
const db=new Database(process.env.DATA_DIR+"/homestead.sqlite",{readonly:true});
const q=JSON.parse(process.argv[1]);
const row=db.prepare(q.sql).get(...q.params);
console.log(JSON.stringify(row||null));
`;
    const out = execFileSync(
      "docker",
      ["exec", "-e", `DATA_DIR=${process.env.VERIFY_DOCKER_DATA_DIR || "/tmp/candidate-data"}`, dockerDb, "node", "-e", script, payload],
      { encoding: "utf8" },
    ).trim();
    return out ? JSON.parse(out) : null;
  }
  const db = new Database(join(dataDir, "homestead.sqlite"), { readonly: true });
  try {
    return db.prepare(sql).get(...params) || null;
  } finally {
    db.close();
  }
}

const phone = `6533${String(Date.now()).slice(-4)}`;
await say("Hola, tengo una fuga en el lavamanos");
// Avoid the word "cancel" in the name — it can trigger cancel intent.
await say(`Soy Bruno Scope, teléfono ${phone}, vivo en El Cangrejo casa`);
let offerTurn = await say("¿Qué horarios tienen disponibles?");
let offered = parseOfferedSlots(offerTurn.reply || "");
// Legacy / some agents ask for a day first — pin a weekday then re-ask.
if (!offered.length) {
  offerTurn = await say("Para el lunes o martes, ¿qué horarios tienen?");
  offered = parseOfferedSlots(offerTurn.reply || "");
}
if (!offered.length) {
  offerTurn = await say("Muéstrame los horarios concretos con día y hora");
  offered = parseOfferedSlots(offerTurn.reply || "");
}
record(
  "offer_slots_parsed",
  offered.length >= 1,
  offered.length ? offered.map((s) => s.when).join(", ") : `raw=${String(offerTurn.reply).slice(0, 160)}`,
);
if (!offered.length) {
  const payload = {
    ok: false,
    reason: "no_offered_slots_parsed",
    note: "Refusal of an unoffered time is not a flake; this failure means no parseable offer was obtained.",
    results,
    transcript,
  };
  writeFileSync(join(OUT, "verify-api-cancel-scopes.json"), JSON.stringify(payload, null, 2));
  process.exit(1);
}

const chosen = offered[0];
const booked = await say(chosen.pickPhrase);
const cid = cookie.replace(/^hs_cid=/, "").split(";")[0];
const conv = dbQuery(`SELECT state_json, lead_public_id FROM concierge_conversations WHERE id = ?`, [cid]);
let state = {};
try {
  state = JSON.parse(conv?.state_json || "{}");
} catch {
  state = {};
}
const leadId = state.activeLeadId || conv?.lead_public_id || "";
const apptId = state.appointmentId || "";
const cardWhen = booked.requestCard?.when || "";
record(
  "booked",
  Boolean(apptId) && (cardWhen === chosen.when || cardWhen.includes(chosen.isoTime)),
  `lead=${leadId} appt=${apptId} card.when=${cardWhen} chose=${chosen.when} phrase=${chosen.pickPhrase}`,
);
record(
  "booked_not_unoffered_slot",
  !/no tenemos disponibilidad|no (está|esta) disponible|horario no ofrecido|slot_not_offered/i.test(booked.reply || ""),
  String(booked.reply).slice(0, 160),
);

const cancelAsk = await say("Quiero cancelar solo la cita, no la solicitud");
let appt = apptId
  ? dbQuery(`SELECT status FROM revenue_appointments WHERE appointment_id = ?`, [apptId])
  : null;
const alreadyCancelled =
  /CANCELLED/i.test(String(appt?.status || "")) ||
  /cancel[eé] (únicamente |solo )?la visita|cita (ya )?cancelad/i.test(cancelAsk.reply || "");
const awaitingConfirm =
  /confirmas|responde\s+"sí"|responde sí/i.test(cancelAsk.reply || "") && !alreadyCancelled;

let turnAfterCancel = cancelAsk;
if (awaitingConfirm) {
  turnAfterCancel = await say("sí");
} else if (!alreadyCancelled) {
  // Still active and no clear confirm prompt — one "sí" as last resort.
  turnAfterCancel = await say("sí");
}
// If already cancelled on the ask turn, do NOT send "sí" (avoids accidental rebook).

appt = apptId
  ? dbQuery(`SELECT status FROM revenue_appointments WHERE appointment_id = ?`, [apptId])
  : null;
const req = leadId ? dbQuery(`SELECT status FROM service_requests WHERE public_id = ?`, [leadId]) : null;
const cardA = turnAfterCancel.requestCard;
const confirmAsks = transcript.filter((t) =>
  /confirmas que (deseas )?cancel|responde\s+"sí"/i.test(t.reply || ""),
).length;
record(
  "A_one_confirm_cancels_appt",
  /CANCELLED/i.test(String(appt?.status || "")) && !/CANCELLED/i.test(String(req?.status || "")),
  `appt=${appt?.status} req=${req?.status} confirmAsks=${confirmAsks} alreadyOnAsk=${alreadyCancelled}`,
);
record(
  "A_request_stays_open",
  req && !/CANCELLED/i.test(String(req.status || "")),
  `req=${req?.status}`,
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
const cancelReqAsk = await say("Cancela la solicitud completa por favor");
const leadFromCard =
  cancelReqAsk.requestCard?.publicId ||
  (cancelReqAsk.reply || "").match(/HS-\d{4}-\d+/i)?.[0] ||
  "";
let confB = cancelReqAsk;
if (/confirmas|responde\s+"sí"/i.test(cancelReqAsk.reply || "")) {
  confB = await say("sí");
}
const cidB = cookie.replace(/^hs_cid=/, "").split(";")[0];
const convB = dbQuery(`SELECT state_json, lead_public_id FROM concierge_conversations WHERE id = ?`, [cidB]);
let stateB = {};
try {
  stateB = JSON.parse(convB?.state_json || "{}");
} catch {
  stateB = {};
}
const leadB =
  leadFromCard ||
  stateB.activeLeadId ||
  convB?.lead_public_id ||
  (confB.reply || "").match(/HS-\d{4}-\d+/i)?.[0] ||
  "";
const reqB =
  (leadB ? dbQuery(`SELECT public_id, status FROM service_requests WHERE public_id = ?`, [leadB]) : null) ||
  dbQuery(
    `SELECT public_id, status FROM service_requests WHERE phone LIKE ? ORDER BY rowid DESC LIMIT 1`,
    [`%${phoneB.slice(-4)}%`],
  );
record(
  "B_request_cancelled",
  /CANCELLED/i.test(String(reqB?.status || "")) || /cancel[eé] tu solicitud/i.test(confB.reply || ""),
  `lead=${reqB?.public_id || leadB} status=${reqB?.status} reply=${String(confB.reply).slice(0, 80)}`,
);

const payload = {
  ok: results.every((r) => r.ok),
  layer: dockerDb ? "http+db@candidate-image" : "http+db",
  base,
  chosenSlot: chosen,
  offeredSlots: offered,
  results,
  transcript,
  cid,
  cidB,
};
writeFileSync(join(OUT, "verify-api-cancel-scopes.json"), JSON.stringify(payload, null, 2));
console.log(
  JSON.stringify(
    { ok: payload.ok, chosen: chosen.when, failed: results.filter((r) => !r.ok).map((r) => r.name) },
    null,
    2,
  ),
);
process.exit(payload.ok ? 0 : 1);
