/**
 * Location integrity: geographic zone vs problem place (fixture/room).
 * Layer: funciones (packed) + API chat + DB.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";

process.env.DATA_DIR = process.env.DATA_DIR || "data/agent-dev";
const base = process.env.CONCIERGE_BASE_URL || "http://127.0.0.1:3095";
const OUT =
  process.env.OUT_DIR || "docs/auditoria-homestead-app/evidence/browser-e2e-widget-remote";
mkdirSync(OUT, { recursive: true });
mkdirSync(join(OUT, "CORRELACION"), { recursive: true });

const { applyPackedExtraction, isProblemPlaceNotZone } = await import(
  "../src/lib/concierge/packed-extraction.ts"
);
const { emptyState } = await import("../src/lib/concierge-store.ts").catch(() => ({ emptyState: null }));

function blankState() {
  if (emptyState) return emptyState();
  return {
    service: "",
    problem: "",
    location: "",
    name: "",
    phone: "",
    email: "",
    propertyType: "",
    preferredTime: "",
    preferredDate: "",
    intent: "",
    funnelStage: "",
    leadTemperature: "",
    photoCount: 0,
    contactStatus: "UNKNOWN",
    offeredSlots: [],
    pendingSlot: null,
    appointmentId: "",
    awaitingSlotSelection: false,
    slotOfferToken: "",
    activeLeadId: "",
    historicalSlotLabels: [],
    humanRequested: false,
    lastAvailabilityAt: "",
    detectedServices: [],
    primaryService: "",
    secondaryServices: [],
    facts: {},
    urgency: "normal",
    bookingIntent: false,
    bookingStrategy: "DIRECT_BOOKING",
    bookingSuspended: false,
    questionsAsked: 0,
    humanHandoffRequested: false,
    needsReview: false,
    factConfidence: {},
    corrections: [],
  };
}

const unit = [];
function check(name, ok, detail) {
  unit.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
}

// --- Unit: fixture/room never geographic ---
for (const phrase of ["en la cocina", "debajo del lavamanos", "en el baño", "el lavamanos de la cocina"]) {
  check(`reject_geo_${phrase.replace(/\s+/g, "_")}`, isProblemPlaceNotZone(phrase), phrase);
  const st = applyPackedExtraction(blankState(), `Hola, tengo una fuga ${phrase}`);
  check(
    `extract_no_geo_${phrase.replace(/\s+/g, "_")}`,
    !isProblemPlaceNotZone(st.location || "") &&
      !/\b(lavamanos|cocina|ba[nñ]o)\b/i.test(st.location || ""),
    `location=${st.location || ""} problemLocation=${st.facts?.problemLocation || ""}`,
  );
}

// Problem then residence
let s = applyPackedExtraction(blankState(), "Hola, tengo una fuga en el lavamanos de la cocina");
check("after_problem_no_false_zone", !s.location || !/lavamanos/i.test(s.location), `loc=${s.location || ""}`);
s = applyPackedExtraction(
  { ...s, primaryService: "plumbing", service: "plumbing", problem: s.problem || "fuga lavamanos" },
  "Soy Vera Loc, teléfono 65441234, vivo en San Francisco apto 4",
);
check(
  "san_francisco_wins",
  /san\s*francisco/i.test(s.location || "") && !/lavamanos/i.test(s.location || ""),
  `loc=${s.location} unit=${s.facts?.unit || ""}`,
);
check("unit_4", String(s.facts?.unit || "") === "4", `unit=${s.facts?.unit}`);

// Explicit correction
s = applyPackedExtraction(
  s,
  "Me equivoqué, es en El Cangrejo, apartamento 8",
);
check(
  "correction_cangrejo",
  /^el\s+cangrejo$/i.test(String(s.location || "").trim()) && String(s.facts?.unit || "").includes("8"),
  `loc=${s.location} unit=${s.facts?.unit} problem=${s.problem || ""}`,
);

// --- API journey ---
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
  const row = { user: text, reply: String(json.reply || json.error || "").slice(0, 280), card: json.requestCard };
  transcript.push(row);
  console.log("USER:", text);
  console.log("ASSISTANT:", row.reply.slice(0, 160));
  return row;
}

const phone = `6548${String(Date.now()).slice(-4)}`;
await say("Hola, tengo una fuga en el lavamanos de la cocina");
await say(`Soy Vera Geo, teléfono ${phone}, vivo en San Francisco apto 4`);
await say("¿Qué horarios tienen disponibles?");
const offer = transcript[transcript.length - 1]?.reply || "";
const hit = offer.match(/(\d{1,2}):(\d{2})\s*([ap])\.\s*m\./i);
const pick = hit
  ? `Me sirve ${hit[1]}:${hit[2]} ${hit[3].toLowerCase() === "p" ? "p. m." : "a. m."}`
  : "Me sirve la opción 1";
await say(pick);

const cid = cookie.replace(/^hs_cid=/, "").split(";")[0];
const db = new Database(join(process.env.DATA_DIR, "homestead.sqlite"));
const conv = db.prepare(`SELECT state_json, lead_public_id FROM concierge_conversations WHERE id = ?`).get(cid);
let state = {};
try {
  state = JSON.parse(conv?.state_json || "{}");
} catch {
  state = {};
}
const leadId = state.activeLeadId || conv?.lead_public_id || "";
const sr = leadId
  ? db.prepare(`SELECT public_id, message, facts_json, property FROM service_requests WHERE public_id = ?`).get(leadId)
  : null;
let facts = {};
try {
  facts = JSON.parse(sr?.facts_json || "{}");
} catch {
  facts = {};
}

check(
  "api_conv_location_sf",
  /san\s*francisco/i.test(state.location || "") && !/lavamanos/i.test(state.location || ""),
  `conv.location=${state.location} unit=${state.facts?.unit}`,
);
check(
  "api_hs_location_sf",
  /san\s*francisco/i.test(String(facts.location || "")) &&
    !/lavamanos/i.test(String(facts.location || "")) &&
    !/Zona:\s*El Lavamanos/i.test(String(sr?.message || "")),
  `hs.location=${facts.location} msgHasLavamanos=${/lavamanos/i.test(sr?.message || "")}`,
);
check("api_unit_4", String(state.facts?.unit || facts.facts?.unit || "") === "4", {
  convUnit: state.facts?.unit,
  hsUnit: facts.facts?.unit,
});

// Reload = re-read conversation (cookie same) — send a no-op confirm
await say("ok, confirmo la zona");
const conv2 = db.prepare(`SELECT state_json FROM concierge_conversations WHERE id = ?`).get(cid);
const state2 = JSON.parse(conv2?.state_json || "{}");
check(
  "after_reload_turn_sf",
  /san\s*francisco/i.test(state2.location || ""),
  `loc=${state2.location}`,
);

// Cancel appointment path (light) then correction on a fresh? User asked correction on conversation.
await say("Me equivoqué, es en El Cangrejo, apartamento 8");
const conv3 = db.prepare(`SELECT state_json FROM concierge_conversations WHERE id = ?`).get(cid);
const state3 = JSON.parse(conv3?.state_json || "{}");
const sr3 = leadId
  ? db.prepare(`SELECT message, facts_json FROM service_requests WHERE public_id = ?`).get(leadId)
  : null;
let facts3 = {};
try {
  facts3 = JSON.parse(sr3?.facts_json || "{}");
} catch {
  facts3 = {};
}
check(
  "correction_api_cangrejo",
  /cangrejo/i.test(state3.location || "") &&
    !/^en\s+/i.test(String(state3.location || "").trim()) &&
    /8/.test(String(state3.facts?.unit || "")) &&
    /fuga|lavamanos/i.test(state3.problem || ""),
  `loc=${state3.location} unit=${state3.facts?.unit} problem=${String(state3.problem || "").slice(0, 60)}`,
);
check(
  "correction_hs_synced",
  /cangrejo/i.test(String(facts3.location || "")) &&
    /Cangrejo/i.test(String(sr3?.message || "")) &&
    !/Zona:\s*San Francisco/i.test(String(sr3?.message || "")),
  `hs.location=${facts3.location} msg=${String(sr3?.message || "").slice(0, 160)}`,
);

// Cancel full request to leave clean
await say("Quiero cancelar la solicitud completa");
await say("sí");

db.close();

const before = {
  hs068: {
    note: "pre-fix evidence from CORRELACION/cancel-scopes-browser-HS068.json",
    location: "El Lavamanos De La Cocina",
    unit: "4",
    problem: "Hola, tengo una fuga en el lavamanos de la cocina",
    hsMessageHadFalseZone: true,
  },
};

const ok = unit.every((u) => u.ok);
const payload = {
  ok,
  layer: "funciones+api+db",
  checks: unit,
  leadId,
  conversationId: cid,
  after: {
    location: state3.location,
    unit: state3.facts?.unit,
    problem: state3.problem,
    hsLocation: facts3.location,
  },
  before,
  transcript,
};
writeFileSync(join(OUT, "verify-location-geo-vs-problem.json"), JSON.stringify(payload, null, 2));
writeFileSync(
  join(OUT, "CORRELACION", `location-geo-${leadId || cid}.json`),
  JSON.stringify({ before, after: payload.after, leadId, conversationId: cid, checks: unit }, null, 2),
);
console.log(JSON.stringify({ ok, failed: unit.filter((u) => !u.ok).map((u) => u.name) }, null, 2));
process.exit(ok ? 0 : 1);
