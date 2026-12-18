/**
 * Synthetic smoke against production loopback after eef0bfb deploy.
 * Isolates notifications via utm.hs_test=1 + WAVE-A-TEST name (skips outbox/FCM).
 * Journey: create → book offered slot → zone → address correction → cancel appt → cancel request.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(process.env.VERIFY_REQUIRE_FROM || "/app/package.json");
const Database = require("better-sqlite3");

const base = process.env.CONCIERGE_BASE_URL || "http://127.0.0.1:3000";
const dataDir = process.env.DATA_DIR || "/app/data";
const OUT = process.env.OUT_DIR || "/tmp/smoke-eef0bfb";
const STAMP = process.env.SMOKE_STAMP || new Date().toISOString().replace(/[:.]/g, "").slice(0, 15);
mkdirSync(OUT, { recursive: true });

const MONTHS = {
  ene: 1, enero: 1, feb: 2, febrero: 2, mar: 3, marzo: 3, abr: 4, abril: 4,
  may: 5, mayo: 5, jun: 6, junio: 6, jul: 7, julio: 7, ago: 8, agosto: 8,
  sep: 9, septiembre: 9, oct: 10, octubre: 10, nov: 11, noviembre: 11, dic: 12, diciembre: 12,
};
const MONTH_FULL = {
  1: "enero", 2: "febrero", 3: "marzo", 4: "abril", 5: "mayo", 6: "junio",
  7: "julio", 8: "agosto", 9: "septiembre", 10: "octubre", 11: "noviembre", 12: "diciembre",
};

function parseOfferedSlots(text) {
  const slots = [];
  const patterns = [
    /\b(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)\s*,?\s*(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\s*,?\s*a\s+las\s+(\d{1,2}):(\d{2})\s*([ap])\.?\s*m\.?/gi,
    /\b(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)\s*,?\s*(\d{1,2})\s+(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\s*,?\s*(\d{1,2}):(\d{2})\s*([ap])\.?\s*m\.?/gi,
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(text || ""))) {
      const weekday = m[1];
      const day = Number(m[2]);
      const month = MONTHS[m[3].toLowerCase()];
      if (!month) continue;
      const hour12 = Number(m[4]);
      const minute = m[5];
      const ampm = m[6].toLowerCase();
      let hour24 = hour12 % 12;
      if (ampm === "p") hour24 += 12;
      const year = new Date().getFullYear();
      const isoDate = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const isoTime = `${String(hour24).padStart(2, "0")}:${minute}`;
      const when = `${isoDate} ${isoTime}`;
      if (slots.some((s) => s.when === when)) continue;
      slots.push({
        when,
        isoDate,
        isoTime,
        pickPhrase: `Me sirve el ${weekday} ${day} de ${MONTH_FULL[month]} a las ${hour12}:${minute} ${ampm === "p" ? "p. m." : "a. m."}`,
      });
    }
  }
  return slots;
}

let cookie = "";
const transcript = [];
const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
}

async function say(text, extra = {}) {
  const body = { message: text, ...extra };
  const res = await fetch(`${base}/api/concierge/chat`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
      origin: base.replace(/\/$/, ""),
    },
    body: JSON.stringify(body),
  });
  const set = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  for (const c of set) {
    const [pair] = c.split(";");
    if (pair.startsWith("hs_cid=")) cookie = pair;
  }
  const json = await res.json().catch(() => ({}));
  const row = {
    user: text,
    status: res.status,
    reply: json.reply || json.error || "",
    requestCard: json.requestCard || null,
  };
  transcript.push(row);
  console.log("USER:", text);
  console.log("ASSISTANT:", String(row.reply).slice(0, 200));
  if (row.requestCard) console.log("CARD:", JSON.stringify(row.requestCard));
  return row;
}

function db(sql, params = []) {
  const d = new Database(join(dataDir, "homestead.sqlite"), { readonly: true });
  try {
    return d.prepare(sql).get(...params) || null;
  } finally {
    d.close();
  }
}

function dbAll(sql, params = []) {
  const d = new Database(join(dataDir, "homestead.sqlite"), { readonly: true });
  try {
    return d.prepare(sql).all(...params);
  } finally {
    d.close();
  }
}

// Start with hs_test=1 so outbox/FCM are skipped for this conversation's leads
await say("Hola, tengo una fuga en el lavamanos", {
  utm: { hs_test: "1", utm_campaign: "WAVE-A-TEST-eef0bfb" },
});
const phone = "60001111"; // reserved test national — isTestHandoff
// Use TEST marker in name + reserved test phone pattern if needed
await say(
  `Soy WAVE-A-TEST SMOKE-eef0bfb-${STAMP}, teléfono ${phone}, vivo en San Francisco apto 4`,
);
let offer = await say("¿Qué horarios tienen disponibles?");
let slots = parseOfferedSlots(offer.reply);
if (!slots.length) {
  offer = await say("Para el martes o miércoles, ¿qué horarios tienen?");
  slots = parseOfferedSlots(offer.reply);
}
check("slots_offered", slots.length >= 1, slots.map((s) => s.when).join(", ") || offer.reply.slice(0, 120));
if (!slots.length) {
  writeFileSync(join(OUT, "smoke-eef0bfb.json"), JSON.stringify({ ok: false, checks, transcript }, null, 2));
  process.exit(1);
}
// Prefer a later-day slot when available to reduce collision with real bookings
const chosen = slots[slots.length - 1];
const booked = await say(chosen.pickPhrase);
const cid = cookie.replace(/^hs_cid=/, "").split(";")[0];
const conv = db(`SELECT state_json, engine, agent_version, lead_public_id FROM concierge_conversations WHERE id = ?`, [cid]);
const state = JSON.parse(conv?.state_json || "{}");
const leadId = state.activeLeadId || booked.requestCard?.publicId || "";
const apptId = state.appointmentId || "";
check("booked", Boolean(apptId && leadId), { leadId, apptId, when: booked.requestCard?.when, chose: chosen.when });
check("agent_version_v4", String(conv?.agent_version || "") === "v4", {
  engine: conv?.engine,
  agent_version: conv?.agent_version,
});
const srCols = dbAll(`PRAGMA table_info(service_requests)`).map((c) => c.name);
const hasCidCol = srCols.includes("conversation_id");
const sr = hasCidCol
  ? db(`SELECT is_test, conversation_id, status FROM service_requests WHERE public_id = ?`, [leadId])
  : db(`SELECT is_test, status FROM service_requests WHERE public_id = ?`, [leadId]);
check("is_test_isolated", Number(sr?.is_test) === 1, sr);
check(
  "conversation_id_linked",
  hasCidCol ? String(sr?.conversation_id || "") === cid : true,
  hasCidCol
    ? { conversation_id: sr?.conversation_id, cid }
    : { note: "conversation_id column absent — skipped link assert; schema migrate separately" },
);

await say("ok, confirmo la zona");
const corr = await say("Me equivoqué, es en El Cangrejo, apartamento 8");
const state2 = JSON.parse(db(`SELECT state_json FROM concierge_conversations WHERE id = ?`, [cid])?.state_json || "{}");
const appts = dbAll(
  `SELECT appointment_id, date, start_time, status FROM revenue_appointments WHERE lead_id = ? AND status NOT IN ('CANCELLED','NO_SHOW')`,
  [leadId],
);
check("address_updated", /cangrejo/i.test(state2.location || ""), state2.location);
check("single_appt", appts.length === 1 && appts[0].appointment_id === apptId, appts);
check("slot_preserved", appts[0] && `${appts[0].date} ${appts[0].start_time}` === chosen.when, {
  appt: appts[0],
  chosen: chosen.when,
});
check("no_rebook_ask", !/reserva(r|mos)|elige (un )?horario|qué horarios/i.test(corr.reply || ""), corr.reply.slice(0, 120));

const cancelAsk = await say("Quiero cancelar solo la cita, no la solicitud");
let already = /cancel[eé].*visita|cita.*cancelad/i.test(cancelAsk.reply || "");
if (/confirmas|responde\s*"sí"/i.test(cancelAsk.reply || "") && !already) {
  await say("sí");
}
const apptAfter = db(`SELECT status FROM revenue_appointments WHERE appointment_id = ?`, [apptId]);
const reqAfter = db(`SELECT status FROM service_requests WHERE public_id = ?`, [leadId]);
check("appt_cancelled", /CANCELLED/i.test(String(apptAfter?.status || "")), apptAfter?.status);
check("request_still_open", !/CANCELLED/i.test(String(reqAfter?.status || "")), reqAfter?.status);

const cancelReq = await say("Cancela la solicitud completa por favor");
if (/confirmas|responde\s*"sí"/i.test(cancelReq.reply || "")) {
  await say("sí");
}
const reqFinal = db(`SELECT status FROM service_requests WHERE public_id = ?`, [leadId]);
check("request_cancelled", /CANCELLED/i.test(String(reqFinal?.status || "")), reqFinal?.status);

const openLeft = dbAll(
  `SELECT appointment_id, status FROM revenue_appointments WHERE lead_id = ? AND status NOT IN ('CANCELLED','NO_SHOW')`,
  [leadId],
);
check("slots_freed", openLeft.length === 0, openLeft);

const payload = {
  ok: checks.every((c) => c.ok),
  stamp: STAMP,
  conversationId: cid,
  leadId,
  apptId,
  chosen,
  agent_version: conv?.agent_version,
  engine: conv?.engine,
  checks,
  transcript,
};
writeFileSync(join(OUT, "smoke-eef0bfb.json"), JSON.stringify(payload, null, 2));
console.log(JSON.stringify({ ok: payload.ok, failed: checks.filter((c) => !c.ok).map((c) => c.name), leadId, apptId }, null, 2));
process.exit(payload.ok ? 0 : 1);
