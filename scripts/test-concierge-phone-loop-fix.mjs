/**
 * Isolated conversation suite for phone-loop fix (n8n remote + real tools).
 * PASS requires comprehension / no phone hammering — not just HTTP 200 / DONE.
 */
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const Database = require("better-sqlite3");

const root = process.cwd();
const base = process.env.CONCIERGE_BASE_URL || "http://127.0.0.1:3095";
const secretFile = join(root, "data", "n8n-isolated", ".secret");
const secret =
  process.env.CONCIERGE_INTERNAL_SECRET ||
  (existsSync(secretFile) ? readFileSync(secretFile, "utf8").trim() : "");
if (!secret) {
  console.error("Missing CONCIERGE_INTERNAL_SECRET");
  process.exit(2);
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const evidenceDir = join(
  root,
  "docs",
  "auditoria-homestead-app",
  "evidence",
  `concierge-phone-loop-fix-${stamp}`,
);
mkdirSync(evidenceDir, { recursive: true });

const PHONE_HAMMER =
  /para completar el registro,\s*¿?me compartes un tel[eé]fono/i;

function jarFactory() {
  const jar = new Map();
  return {
    store(res) {
      const raw = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
      for (const c of raw) {
        const [pair] = c.split(";");
        const i = pair.indexOf("=");
        if (i > 0) jar.set(pair.slice(0, i), pair.slice(i + 1));
      }
    },
    header() {
      return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    },
    cid() {
      return jar.get("hs_cid") || "";
    },
  };
}

async function say(jar, text) {
  const res = await fetch(`${base}/api/concierge/chat`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: jar.header(),
      origin: base.replace(/\/$/, ""),
    },
    body: JSON.stringify({ message: text }),
  });
  jar.store(res);
  const json = await res.json().catch(() => ({}));
  return {
    user: text,
    statusHttp: res.status,
    ok: json.ok,
    reply: String(json.reply || ""),
    turnId: json.turnId || "",
    status: json.status || "",
    leadId: json.leadId || null,
    engine: json.engine || "",
    error: json.error || "",
  };
}

async function toolTrace(conversationId, turnId, text) {
  const headers = {
    "content-type": "application/json",
    "x-homestead-internal-secret": secret,
  };
  const interpret = await fetch(`${base}/api/internal/concierge/interpret`, {
    method: "POST",
    headers,
    body: JSON.stringify({ conversationId, turnId, text }),
  }).then((r) => r.json());
  // Fresh chat turn already ran; for diagnosis read get_context after chat.
  const ctx = await fetch(`${base}/api/internal/concierge/get_context`, {
    method: "POST",
    headers,
    body: JSON.stringify({ conversationId }),
  }).then((r) => r.json());
  return { interpret, ctx };
}

function dbState(cid) {
  const dbPath = join(root, "data", "control-test", "homestead.sqlite");
  if (!existsSync(dbPath) || !cid) return null;
  const db = new Database(dbPath, { readonly: true });
  try {
    const conv = db
      .prepare(`SELECT state_json FROM concierge_conversations WHERE id = ?`)
      .get(cid);
    const turns = db
      .prepare(
        `SELECT turn_id, status, user_text, reply_json, error_code
         FROM concierge_turns WHERE conversation_id = ? ORDER BY rowid ASC`,
      )
      .all(cid);
    return {
      state: conv ? JSON.parse(conv.state_json || "{}") : null,
      turns,
    };
  } finally {
    db.close();
  }
}

const results = [];
let failed = 0;
function check(name, pass, detail = "") {
  const row = `${pass ? "PASS" : "FAIL"} ${name}${detail ? ` · ${detail}` : ""}`;
  results.push(row);
  if (!pass) {
    failed += 1;
    console.error(row);
  } else console.log(row);
}

async function runCase(label, messages, assertFn) {
  const jar = jarFactory();
  const transcript = [];
  for (const msg of messages) {
    const row = await say(jar, msg);
    transcript.push(row);
    console.log(`[${label}] U: ${msg}`);
    console.log(`[${label}] A: ${(row.reply || "").slice(0, 280)}`);
  }
  const cid = jar.cid();
  const snap = dbState(cid);
  const verdict = assertFn(transcript, snap, cid);
  writeFileSync(
    join(evidenceDir, `${label}.json`),
    JSON.stringify({ label, cid, transcript, state: snap?.state || null, verdict }, null, 2),
    "utf8",
  );
  return { label, transcript, snap, cid, verdict };
}

const cases = [];

// A — exact reported dialog (repeat 3x)
for (let i = 1; i <= 3; i += 1) {
  cases.push(
    await runCase(
      `A-caso-real-${i}`,
      [
        "Tengo una fuga de agua en el baño, parece de plomería debajo del lavamanos.",
        "Antes del teléfono: es un apartamento y la fuga empezó ayer en la noche.",
      ],
      (t, snap) => {
        const r1 = t[0]?.reply || "";
        const r2 = t[1]?.reply || "";
        const state = snap?.state || {};
        const facts = state.facts || {};
        const checks = {
          t1_done: t[0]?.status === "DONE" || t[0]?.ok,
          t2_done: t[1]?.status === "DONE" || t[1]?.ok,
          no_hammer_t2: !PHONE_HAMMER.test(r2),
          acknowledges: /apartamento|anoche|ayer|lavamanos|fuga/i.test(r2),
          property: /apartment|apartamento/i.test(String(state.propertyType || facts.propertyType || "")),
          duration: Boolean(facts.duration),
          deferred: facts.contactDeferred === "1",
          not_fake_folio: !/solicitud registrada|visita confirmada|folio\s+HS-/i.test(r2),
          different_from_t1: r2.trim() !== r1.trim(),
        };
        return checks;
      },
    ),
  );
}

// B — three details before phone
cases.push(
  await runCase(
    "B-tres-detalles",
    [
      "Hay una fuga de plomería debajo del lavamanos",
      "Es un apartamento, empezó anoche, y está en el baño principal. Todavía no el teléfono.",
    ],
    (t, snap) => {
      const r2 = t[1]?.reply || "";
      const facts = snap?.state?.facts || {};
      return {
        no_hammer: !PHONE_HAMMER.test(r2),
        uses_facts: /apartamento|anoche|baño|zona/i.test(r2),
        deferred: facts.contactDeferred === "1" || /despu[eé]s|zona/i.test(r2),
      };
    },
  ),
);

// C — price before contact
cases.push(
  await runCase(
    "C-precio",
    [
      "Necesito plomería por una fuga en el baño",
      "¿Cuánto cuesta? Aún no te doy mi número.",
    ],
    (t) => {
      const r2 = t[1]?.reply || "";
      return {
        answers_price: /diagn[oó]stico|tarifa|costo|cotiz|t[eé]cnico/i.test(r2),
        no_invented_price: !/\$\s*\d|B\/\.?\s*\d|USD\s*\d/i.test(r2),
        no_hammer: !PHONE_HAMMER.test(r2),
      };
    },
  ),
);

// D — refuse phone
cases.push(
  await runCase(
    "D-rechaza-telefono",
    [
      "Tengo fuga de agua debajo del lavamanos",
      "Todavía no quiero dar mi número.",
    ],
    (t, snap) => {
      const r2 = t[1]?.reply || "";
      return {
        respects: !PHONE_HAMMER.test(r2) || /despu[eé]s|cuando quieras|zona/i.test(r2),
        deferred: snap?.state?.facts?.contactDeferred === "1",
        useful: /zona|barrio|formulario|whatsapp|despu[eé]s|retomar/i.test(r2),
      };
    },
  ),
);

// E — all data in one message
cases.push(
  await runCase(
    "E-todo-junto",
    [
      "Soy Ana Prueba, teléfono 61112233, estoy en San Francisco, tengo fuga debajo del lavamanos desde ayer",
    ],
    (t, snap) => {
      const r = t[0]?.reply || "";
      const state = snap?.state || {};
      return {
        phone_valid: state.contactStatus === "VALID",
        has_location: Boolean(state.location),
        no_reask_phone: !/me compartes un tel[eé]fono/i.test(r),
        progressed: /zona|horario|folio|solicitud|visita|d[ií]a/i.test(r) || Boolean(state.activeLeadId),
      };
    },
  ),
);

// F — correct phone and location
cases.push(
  await runCase(
    "F-correccion",
    [
      "Fuga en baño, me llamo Luis Prueba, tel 61110000, en Bethania",
      "perdón el correcto es 62220000 y estoy en Costa del Este",
    ],
    (t, snap) => {
      const state = snap?.state || {};
      const phone = String(state.phone || "");
      return {
        phone_corrected: /62220000|50762220000/.test(phone.replace(/\D/g, "")) || phone.includes("6222"),
        location_corrected: /Costa del Este/i.test(state.location || ""),
      };
    },
  ),
);

// G — second service
cases.push(
  await runCase(
    "G-segundo-servicio",
    [
      "Soy Marta Prueba tel 63334455 en Paitilla, fuga de plomería debajo del lavamanos",
      "también necesito un electricista por un tomacorriente",
    ],
    (t) => {
      const r2 = t[1]?.reply || "";
      return {
        asks_choice: /seguir|otra|segunda|electric|plomer/i.test(r2),
        no_silent_replace: !/solo electric/i.test(r2),
      };
    },
  ),
);

// H — book directly
cases.push(
  await runCase(
    "H-agendar",
    [
      "Quiero agendar plomería, soy Pedro Prueba, 64445566, en Obarrio, fuga lavamanos. Agendemos ya.",
    ],
    (t, snap) => {
      const r = t[0]?.reply || "";
      const state = snap?.state || {};
      return {
        phone_ok: state.contactStatus === "VALID",
        advances: /horario|d[ií]a|disponib|visita|folio|opcion/i.test(r),
        no_fake_confirm: !/visita confirmada|cita reservada/i.test(r) || Boolean(state.appointmentId),
      };
    },
  ),
);

// I — create → book → reschedule → cancel (isolated dry-run)
{
  const jar = jarFactory();
  const transcript = [];
  const steps = [
    "Soy Rita Prueba, 65556677, en El Cangrejo, fuga plomería lavamanos desde ayer",
    "quiero ver horarios",
    "me sirve el primero",
    "necesito reprogramar la cita",
    "cancelar la cita por favor",
    "sí, confirma la cancelación",
  ];
  for (const msg of steps) {
    const row = await say(jar, msg);
    transcript.push(row);
    console.log(`[I-lifecycle] U: ${msg}`);
    console.log(`[I-lifecycle] A: ${(row.reply || "").slice(0, 280)}`);
  }
  const cid = jar.cid();
  const snap = dbState(cid);
  const replies = transcript.map((t) => t.reply || "").join("\n");
  const verdict = {
    created: /HS-\d{4}-\d+/i.test(replies) || Boolean(snap?.state?.activeLeadId),
    offered_slots: /horarios|1\)|dispon/i.test(replies),
    no_fake_without_persist: !(/visita confirmada/i.test(replies) && !snap?.state?.appointmentId),
    cancel_path: /cancel/i.test(replies),
    all_done: transcript.every((t) => t.status === "DONE" || t.ok),
  };
  cases.push({ label: "I-lifecycle", transcript, snap, cid, verdict });
  writeFileSync(
    join(evidenceDir, "I-lifecycle.json"),
    JSON.stringify({ label: "I-lifecycle", cid, transcript, state: snap?.state || null, verdict }, null, 2),
    "utf8",
  );
}

// J — n8n/tool failure recovery (bad secret → clear error; healthy stack still answers)
{
  const jar = jarFactory();
  const t1 = await say(jar, "hola tengo una fuga de plomería");
  const bad = await fetch(`${base}/api/internal/concierge/compose_ask`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-homestead-internal-secret": "definitely-wrong-secret",
    },
    body: JSON.stringify({ conversationId: jar.cid(), kind: "missing" }),
  });
  const badJson = await bad.json().catch(() => ({}));
  const t2 = await say(jar, "sigue siendo una fuga debajo del lavamanos");
  const verdict = {
    healthy_turn: t1.status === "DONE" || t1.ok,
    unauthorized_tool: bad.status === 401 || badJson.code === "unauthorized",
    recovers: (t2.status === "DONE" || t2.ok) && Boolean(t2.reply),
    no_hammer: !PHONE_HAMMER.test(t2.reply || ""),
  };
  const transcript = [t1, { user: "(tool auth fail probe)", reply: JSON.stringify(badJson), statusHttp: bad.status }, t2];
  cases.push({ label: "J-failure-recovery", transcript, snap: null, cid: jar.cid(), verdict });
  writeFileSync(
    join(evidenceDir, "J-failure-recovery.json"),
    JSON.stringify({ label: "J-failure-recovery", transcript, verdict }, null, 2),
    "utf8",
  );
  console.log(`[J] unauthorized=${verdict.unauthorized_tool} recovers=${verdict.recovers}`);
}

// Summarize A repeats
for (const c of cases.filter((x) => x.label.startsWith("A-"))) {
  const v = c.verdict || {};
  check(
    c.label,
    Object.values(v).every(Boolean),
    JSON.stringify(v),
  );
}
for (const c of cases.filter((x) => !x.label.startsWith("A-"))) {
  const v = c.verdict || {};
  check(c.label, Object.values(v).every(Boolean), JSON.stringify(v));
}

// Write report
const md = [
  `# Phone-loop fix evidence ${stamp}`,
  "",
  `Base: ${base}`,
  "",
  "## Results",
  ...results.map((r) => `- ${r}`),
  "",
  "## Before (defect — historical)",
  "See prior evidence: bot repeated «Para completar el registro, ¿me compartes un teléfono de contacto?»",
  "Root cause: `toolComposeAsk` kind=missing hardcoded phone template; n8n ASK_MISSING → compose_ask → finalize; **no model call**.",
  "",
  "## After transcripts",
  ...cases.flatMap((c) => [
    `### ${c.label}`,
    ...(c.transcript || []).flatMap((t) => [`- **U:** ${t.user}`, `- **A:** ${t.reply}`, `- status=${t.status} engine=${t.engine} http=${t.statusHttp}`]),
    "",
  ]),
].join("\n");

writeFileSync(join(evidenceDir, "REPORT.md"), md, "utf8");
writeFileSync(join(evidenceDir, "RESULTS.json"), JSON.stringify({ results, failed }, null, 2), "utf8");
console.log(`\nEvidence: ${evidenceDir}`);
console.log(failed ? `FAILED ${failed}` : "ALL CHECKS PASSED");
process.exit(failed ? 1 : 0);
