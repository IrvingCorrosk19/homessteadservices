/**
 * Directed: problem → data → book → confirm zone → correct address → reload.
 * Asserts single appointment, preserved slot, updated address, coherent replies.
 * Also repeats post-persist reply failure (inject) and clears inject after.
 */
import { writeFileSync, mkdirSync, unlinkSync, existsSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";

const base = process.env.CONCIERGE_BASE_URL || "http://127.0.0.1:3095";
const dataDir = process.env.DATA_DIR || "data/agent-dev";
const OUT =
  process.env.OUT_DIR || "docs/auditoria-homestead-app/evidence/browser-e2e-widget-remote";
mkdirSync(OUT, { recursive: true });
mkdirSync(join(OUT, "CORRELACION"), { recursive: true });

const injectFile = join(dataDir, ".concierge-test-inject");
const dbPath = join(dataDir, "homestead.sqlite");

function clearInject() {
  try {
    if (existsSync(injectFile)) unlinkSync(injectFile);
  } catch {
    /* ignore */
  }
  delete process.env.CONCIERGE_TEST_INJECT;
}

function setInject(flag) {
  writeFileSync(injectFile, flag, "utf8");
}

const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
}

let cookie = "";
const transcript = [];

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
  const row = {
    user: text,
    status: res.status,
    reply: String(json.reply || json.error || ""),
    requestCard: json.requestCard || null,
    error: json.error || null,
  };
  transcript.push(row);
  console.log("USER:", text);
  console.log("ASSISTANT:", row.reply.slice(0, 220));
  console.log("CARD:", JSON.stringify(row.requestCard));
  return row;
}

function openAppts(db, leadId) {
  if (!leadId) return [];
  return db
    .prepare(
      `SELECT appointment_id, date, start_time, status FROM revenue_appointments
       WHERE lead_id = ? AND status IN ('CONFIRMED','RESCHEDULED','PROPOSED','REQUESTED')
       ORDER BY date, start_time`,
    )
    .all(leadId);
}

function rebookAsk(reply) {
  return /problema al (intentar )?reserv|confirma nuevamente|proceder con la reserva|no pude confirmar ese horario|ya no est[aá] disponible/i.test(
    reply,
  );
}

clearInject();
check("inject_cleared_before", !existsSync(injectFile), injectFile);

const phone = `6550${String(Date.now()).slice(-4)}`;
await say("Hola, tengo una fuga en el lavamanos de la cocina");
await say(`Soy Vera Book, teléfono ${phone}, vivo en San Francisco apto 4`);
await say("¿Qué horarios tienen disponibles?");
const offer = transcript[transcript.length - 1]?.reply || "";
const hit = offer.match(/(\d{1,2}):(\d{2})\s*([ap])\.\s*m\./i);
const pick = hit
  ? `Me sirve ${hit[1]}:${hit[2]} ${hit[3].toLowerCase() === "p" ? "p. m." : "a. m."}`
  : "Me sirve la opción 1";

const bookTurn = await say(pick);
const cid = cookie.replace(/^hs_cid=/, "").split(";")[0];
const db = new Database(dbPath);

let conv = db.prepare(`SELECT state_json, lead_public_id FROM concierge_conversations WHERE id = ?`).get(cid);
let state = {};
try {
  state = JSON.parse(conv?.state_json || "{}");
} catch {
  state = {};
}
const leadId = state.activeLeadId || conv?.lead_public_id || "";
let appts = openAppts(db, leadId);
const bookAppt = appts[0];
const when = bookAppt ? `${bookAppt.date} ${bookAppt.start_time}` : "";
const cardWhen = String(bookTurn.requestCard?.when || "");

check(
  "book_persisted",
  Boolean(bookAppt) && /CONFIRMED|RESCHEDULED/i.test(bookAppt.status),
  { appt: bookAppt, stateAppt: state.appointmentId },
);
check(
  "book_reply_coherent",
  Boolean(when) &&
    (bookTurn.reply.includes(bookAppt.start_time) ||
      /confirmad|reservad|qued[oó]|guardad/i.test(bookTurn.reply)) &&
    !rebookAsk(bookTurn.reply),
  bookTurn.reply.slice(0, 200),
);
check(
  "book_card_matches_db",
  bookTurn.requestCard?.status === "scheduled" && cardWhen === when,
  { card: bookTurn.requestCard, when },
);

const zoneTurn = await say("ok, confirmo la zona");
appts = openAppts(db, leadId);
check("zone_no_rebook_ask", !rebookAsk(zoneTurn.reply), zoneTurn.reply.slice(0, 220));
check(
  "zone_mentions_when",
  Boolean(when) &&
    (zoneTurn.reply.includes(bookAppt.start_time) ||
      zoneTurn.reply.includes(when) ||
      /ya est[aá] confirmad|sigue confirmad|est[aá] programad/i.test(zoneTurn.reply) ||
      /(?:^|[^\d])(?:1[0-2]|[1-9]):[0-5]\d\s*p\.?\s*m\.?/i.test(zoneTurn.reply)),
  zoneTurn.reply.slice(0, 220),
);
check("zone_single_appt", appts.length === 1 && appts[0].appointment_id === bookAppt.appointment_id, {
  count: appts.length,
  ids: appts.map((a) => a.appointment_id),
});
check(
  "zone_card_still_scheduled",
  zoneTurn.requestCard?.status === "scheduled" && zoneTurn.requestCard?.when === when,
  zoneTurn.requestCard,
);

const corrTurn = await say("Me equivoqué, es en El Cangrejo, apartamento 8");
conv = db.prepare(`SELECT state_json FROM concierge_conversations WHERE id = ?`).get(cid);
state = JSON.parse(conv?.state_json || "{}");
appts = openAppts(db, leadId);
const sr = leadId
  ? db.prepare(`SELECT message, facts_json FROM service_requests WHERE public_id = ?`).get(leadId)
  : null;
let facts = {};
try {
  facts = JSON.parse(sr?.facts_json || "{}");
} catch {
  facts = {};
}

check(
  "corr_address_updated",
  /cangrejo/i.test(state.location || "") && /8/.test(String(state.facts?.unit || "")),
  { location: state.location, unit: state.facts?.unit },
);
check(
  "corr_hs_synced",
  /cangrejo/i.test(String(facts.location || "")) && /Cangrejo/i.test(String(sr?.message || "")),
  { hsLoc: facts.location },
);
check(
  "corr_slot_preserved",
  appts.length === 1 &&
    appts[0].appointment_id === bookAppt.appointment_id &&
    `${appts[0].date} ${appts[0].start_time}` === when,
  { appts, when },
);
check("corr_no_rebook_ask", !rebookAsk(corrTurn.reply), corrTurn.reply.slice(0, 240));
check(
  "corr_reply_affirms_visit",
  /confirmad|sigue|ya est[aá]|no hace falta/i.test(corrTurn.reply) &&
    (corrTurn.reply.includes(bookAppt.start_time) || corrTurn.reply.includes(when)),
  corrTurn.reply.slice(0, 240),
);
check(
  "corr_card_matches",
  corrTurn.requestCard?.status === "scheduled" && corrTurn.requestCard?.when === when,
  corrTurn.requestCard,
);

const reloadTurn = await say("solo confirmo que quedó todo bien");
appts = openAppts(db, leadId);
check("reload_single_appt", appts.length === 1 && appts[0].appointment_id === bookAppt.appointment_id, {
  count: appts.length,
});
check("reload_no_rebook_ask", !rebookAsk(reloadTurn.reply), reloadTurn.reply.slice(0, 200));
check(
  "reload_card",
  reloadTurn.requestCard?.status === "scheduled" && reloadTurn.requestCard?.when === when,
  reloadTurn.requestCard,
);

// --- Post-persist reply failure (fresh booking path via inject on a new conv) ---
clearInject();
cookie = "";
const phone2 = `6551${String(Date.now()).slice(-4)}`;
await say("Hola, tengo una fuga en el fregadero");
await say(`Soy Nora Persist, teléfono ${phone2}, estoy en Costa del Este apto 2B`);
await say("¿Qué horarios tienen mañana?");
const offer2 = transcript[transcript.length - 1]?.reply || "";
const hit2 = offer2.match(/(\d{1,2}):(\d{2})\s*([ap])\.\s*m\./i);
const pick2 = hit2
  ? `Me sirve ${hit2[1]}:${hit2[2]} ${hit2[3].toLowerCase() === "p" ? "p. m." : "a. m."}`
  : "Me sirve la opción 1";
setInject("REPLY_AFTER_PERSIST_FAILURE");
const injectBook = await say(pick2);
clearInject();
check("inject_cleared_after", !existsSync(injectFile), "cleared");

const cid2 = cookie.replace(/^hs_cid=/, "").split(";")[0];
const conv2 = db.prepare(`SELECT state_json FROM concierge_conversations WHERE id = ?`).get(cid2);
let state2 = {};
try {
  state2 = JSON.parse(conv2?.state_json || "{}");
} catch {
  state2 = {};
}
const lead2 = state2.activeLeadId || "";
const appts2 = openAppts(db, lead2);
const appt2 = appts2[0];
const when2 = appt2 ? `${appt2.date} ${appt2.start_time}` : "";
const injReply = String(injectBook.reply || "");
check(
  "inject_persisted",
  Boolean(appt2) && /CONFIRMED|RESCHEDULED/i.test(appt2.status),
  appt2,
);
check(
  "inject_reply_has_when",
  Boolean(when2) && (injReply.includes(appt2.start_time) || injReply.includes(when2)),
  injReply.slice(0, 240),
);
check(
  "inject_no_retry_ask",
  !rebookAsk(injReply) && (/no hace falta|ya qued[oó] guardado|ya est[aá] confirmad/i.test(injReply) || injReply.includes(when2)),
  injReply.slice(0, 240),
);
check("inject_card_scheduled", injectBook.requestCard?.status === "scheduled" && injectBook.requestCard?.when === when2, {
  card: injectBook.requestCard,
  when2,
});
check(
  "inject_error_fact",
  /openai_reply_after_persist|reply_after_persist/i.test(String(state2.facts?.lastPostPersistReplyError || "")) ||
    /problema t[eé]cnico|ya qued[oó] guardado|visita qued[oó]/i.test(injReply),
  { fact: state2.facts?.lastPostPersistReplyError, reply: injReply.slice(0, 160) },
);

// Cleanup: cancel both requests
for (const c of [cookie]) {
  cookie = c.startsWith("hs_cid=") ? c : `hs_cid=${cid2}`;
  await say("Quiero cancelar la solicitud completa");
  await say("sí");
}
cookie = `hs_cid=${cid}`;
await say("Quiero cancelar la solicitud completa");
await say("sí");
clearInject();

db.close();

const ok = checks.every((c) => c.ok);
const payload = {
  ok,
  layer: "api+db+inject",
  baseShaNote: "built on b47f034 location PASS (kept separate)",
  leadId,
  conversationId: cid,
  appointmentId: bookAppt?.appointment_id || null,
  when,
  leadIdInject: lead2,
  appointmentIdInject: appt2?.appointment_id || null,
  whenInject: when2,
  injectActiveDuringMainFlow: false,
  checks,
  transcript: transcript.map((t) => ({
    user: t.user,
    reply: String(t.reply).slice(0, 320),
    card: t.requestCard
      ? {
          publicId: t.requestCard.publicId,
          status: t.requestCard.status,
          when: t.requestCard.when,
        }
      : null,
  })),
};
writeFileSync(join(OUT, "verify-booking-coherence-hs077.json"), JSON.stringify(payload, null, 2));
writeFileSync(
  join(OUT, "CORRELACION", `booking-coherence-${leadId || cid}.json`),
  JSON.stringify(
    {
      leadId,
      appointmentId: bookAppt?.appointment_id,
      when,
      afterAddress: { location: state.location, unit: state.facts?.unit },
      checks,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ ok, failed: checks.filter((c) => !c.ok).map((c) => c.name) }, null, 2));
process.exit(ok ? 0 : 1);
