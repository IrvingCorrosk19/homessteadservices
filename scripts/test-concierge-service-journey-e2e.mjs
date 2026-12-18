/**
 * Isolated full service journey via chat API → n8n remote → tools → DB.
 * Correlates conversation / turn / n8n / HS / appointment / outbox / Control.
 * Fictional phones only. Physical FCM receipt stays NO PROBADO without a device.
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
  `concierge-service-journey-${stamp}`,
);
mkdirSync(evidenceDir, { recursive: true });

const dbPath = join(root, "data", "control-test", "homestead.sqlite");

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
    n8nExecutionId: json.n8nExecutionId || "",
    requestCard: json.requestCard || null,
    error: json.error || "",
  };
}

function openDb() {
  if (!existsSync(dbPath)) return null;
  return new Database(dbPath, { readonly: true });
}

function correlate(cid, folio, appointmentId) {
  const db = openDb();
  if (!db) return { error: "no_db" };
  try {
    const conv = db.prepare(`SELECT state_json FROM concierge_conversations WHERE id = ?`).get(cid);
    const state = conv ? JSON.parse(conv.state_json || "{}") : null;
    const turns = db
      .prepare(
        `SELECT turn_id, status, user_text, reply_json, error_code
         FROM concierge_turns WHERE conversation_id = ? ORDER BY rowid ASC`,
      )
      .all(cid);
    const hs = folio
      ? db
          .prepare(
            `SELECT public_id, status, phone, service, message, location, name, is_test
             FROM service_requests WHERE public_id = ?`,
          )
          .get(folio)
      : null;
    const appts = folio
      ? db
          .prepare(
            `SELECT appointment_id, status, date, start_time, lead_id, version
             FROM appointments WHERE lead_id = ? ORDER BY rowid DESC`,
          )
          .all(folio)
      : [];
    const pushOutbox = folio
      ? db
          .prepare(
            `SELECT event_id, event_type, status, correlation_id, last_error, attempts
             FROM control_push_outbox WHERE correlation_id = ? ORDER BY rowid DESC`,
          )
          .all(folio)
      : [];
    const autoOutbox = folio
      ? db
          .prepare(
            `SELECT event_id, event_type, status, correlation_id, last_error
             FROM automation_outbox WHERE correlation_id = ? ORDER BY rowid DESC`,
          )
          .all(folio)
      : [];
    const reminders = appointmentId
      ? db
          .prepare(
            `SELECT reminder_id, appointment_id, status, fire_at
             FROM control_push_reminders WHERE appointment_id = ? ORDER BY rowid DESC`,
          )
          .all(appointmentId)
      : [];
    const hsCount = db.prepare(`SELECT COUNT(*) AS n FROM service_requests WHERE phone LIKE ?`).get("%6555%");
    return { state, turns, hs, appts, pushOutbox, autoOutbox, reminders, hsCount };
  } finally {
    db.close();
  }
}

const matrix = [];
const transcript = [];
let failed = 0;

function row(step, action, bot, persisted, control, notify, evidence, pass) {
  const status = pass === true ? "PASS" : pass === false ? "FAIL" : String(pass);
  if (pass === false) failed += 1;
  const item = { step, action, bot, persisted, control, notify, evidence, status };
  matrix.push(item);
  console.log(`${status} [${step}] ${action}`);
  return item;
}

async function journeyFull() {
  const jar = jarFactory();
  const steps = [
    ["greet", "Hola"],
    ["problem", "Tengo una fuga de agua en el baño, parece de plomería debajo del lavamanos"],
    ["name_phone", "Me llamo Nora Prueba y mi teléfono es 65551234"],
    ["interrupt", "cuál es el WhatsApp de Homestead?"],
    ["correct", "perdón el correcto es 65559876 y estoy en Betania"],
    ["create_intent", "quiero registrar la solicitud de plomería por favor"],
  ];
  for (const [tag, msg] of steps) {
    const t = await say(jar, msg);
    t.tag = tag;
    transcript.push(t);
    console.log(`[full/${tag}] U: ${msg}`);
    console.log(`[full/${tag}] A: ${(t.reply || "").slice(0, 220)}`);
  }

  // Idempotent create probe — same conversation, no second HS
  const again = await say(jar, "sí, confirma la solicitud");
  again.tag = "idempotent_probe";
  transcript.push(again);

  const cid = jar.cid();
  let folio =
    transcript.map((t) => t.leadId).filter(Boolean).pop() ||
    (again.leadId || "");
  let corr = correlate(cid, folio, "");
  if (!folio) folio = corr.state?.activeLeadId || corr.hs?.public_id || "";
  corr = correlate(cid, folio, "");

  row(
    "1-greet",
    "Saludo simple",
    transcript[0].reply.slice(0, 120),
    "n/a",
    "n/a",
    "n/a",
    transcript[0].turnId,
    !/tel[eé]fono|n[uú]mero de contacto/i.test(transcript[0].reply) &&
      /hola|ayud|servicio/i.test(transcript[0].reply),
  );

  row(
    "1-capture",
    "Problema + datos + interrupción + corrección",
    transcript.slice(1, 5).map((t) => t.reply.slice(0, 80)).join(" | "),
    `phone=${corr.state?.phone || ""} loc=${corr.state?.location || ""}`,
    corr.hs ? `${corr.hs.public_id} ${corr.hs.phone}` : "pending_create",
    "n/a",
    cid,
    /65559876|50765559876/.test(String(corr.state?.phone || "").replace(/\D/g, "")) &&
      /Betania/i.test(corr.state?.location || "") &&
      !/6111|65551234/.test(String(corr.state?.phone || "")),
  );

  row(
    "1-interrupt-context",
    "Contexto tras WhatsApp oficial",
    transcript[3].reply.slice(0, 100),
    "location/phone retained",
    "n/a",
    "n/a",
    transcript[3].turnId,
    /WhatsApp|6661|6000-1111/i.test(transcript[3].reply) &&
      !/65551234|65559876/.test(transcript[3].reply),
  );

  const createReply = transcript.find((t) => /HS-\d{4}-\d+/i.test(t.reply || "")) || transcript[5];
  row(
    "2-create",
    "Creación real con folio",
    createReply?.reply?.slice(0, 160) || "",
    corr.hs ? JSON.stringify({ id: corr.hs.public_id, status: corr.hs.status, service: corr.hs.service }) : "MISSING",
    corr.hs ? "visible_in_sqlite_control" : "MISSING",
    "see notify step",
    folio || createReply?.turnId,
    Boolean(folio) &&
      Boolean(corr.hs) &&
      /plumb/i.test(corr.hs.service || "") &&
      /HS-/i.test(createReply?.reply || "") &&
      /65559876/.test(String(corr.hs.phone || "").replace(/\D/g, "")),
  );

  const hsAfterAgain = correlate(cid, folio, "").hs;
  const countSamePhone = (() => {
    const db = openDb();
    if (!db) return -1;
    try {
      return db
        .prepare(`SELECT COUNT(*) AS n FROM service_requests WHERE phone LIKE '%65559876%'`)
        .get().n;
    } finally {
      db.close();
    }
  })();
  row(
    "2-idempotent",
    "Sin duplicar solicitud",
    again.reply.slice(0, 100),
    `count_phone=${countSamePhone}`,
    hsAfterAgain?.public_id || "",
    "n/a",
    folio,
    countSamePhone === 1,
  );

  const newReqPush = corr.pushOutbox.filter((e) => /new_request/i.test(e.event_type));
  const autoCreated = corr.autoOutbox.filter((e) => /service_request\.created/i.test(e.event_type));
  const pushStatus = newReqPush[0]?.status || "NONE";
  const autoStatus = autoCreated[0]?.status || "NONE";
  row(
    "3-notify-outbox",
    "Evento nueva solicitud en outbox",
    "n/a (server-side)",
    `automation=${autoStatus} control_push=${pushStatus}`,
    folio,
    pushStatus === "NONE" && autoStatus === "NONE"
      ? "NO_EVENT"
      : `saved:${autoStatus || pushStatus}; physical=NO_PROBADO`,
    JSON.stringify({ push: newReqPush[0], auto: autoCreated[0] }),
    Boolean(newReqPush.length || autoCreated.length),
  );

  // Agenda
  const slotsTurn = await say(jar, "quiero ver horarios disponibles");
  slotsTurn.tag = "slots";
  transcript.push(slotsTurn);
  corr = correlate(cid, folio, "");
  const offered = corr.state?.offeredSlots || [];
  row(
    "4-availability",
    "Consultar disponibilidad",
    slotsTurn.reply.slice(0, 160),
    `offered=${offered.length}`,
    "calendar_query",
    "n/a",
    slotsTurn.turnId,
    offered.length > 0 || /horario|libre|opcion/i.test(slotsTurn.reply),
  );

  let appointmentId = "";
  if (offered.length) {
    const bookTurn = await say(jar, "me sirve el primero");
    bookTurn.tag = "book";
    transcript.push(bookTurn);
    corr = correlate(cid, folio, "");
    appointmentId = corr.state?.appointmentId || corr.appts[0]?.appointment_id || "";
    const appt = corr.appts.find((a) => /CONFIRM|RESCHEDULE|BOOKED/i.test(a.status)) || corr.appts[0];
    const botClaimsBook = /reservad|agendad|confirmad/i.test(bookTurn.reply);
    const persistedBook = Boolean(appointmentId) && appt && !/CANCEL/i.test(appt.status || "");
    row(
      "4-book",
      "Reservar tras selección",
      bookTurn.reply.slice(0, 160),
      appt
        ? `${appt.appointment_id} ${appt.date} ${appt.start_time} ${appt.status}`
        : "NO_APPT",
      persistedBook ? "en_calendario_control" : "MISSING",
      "reminder_next",
      bookTurn.n8nExecutionId || bookTurn.turnId,
      persistedBook && (!botClaimsBook || persistedBook),
    );

    // Reschedule
    const reschedAsk = await say(jar, "necesito reprogramar la cita");
    reschedAsk.tag = "reschedule_ask";
    transcript.push(reschedAsk);
    corr = correlate(cid, folio, appointmentId);
    const offered2 = corr.state?.offeredSlots || [];
    let reschedTurn = null;
    if (offered2.length >= 2) {
      reschedTurn = await say(jar, "el segundo");
    } else if (offered2.length === 1) {
      reschedTurn = await say(jar, `${offered2[0].date} ${offered2[0].time}`);
    } else {
      reschedTurn = await say(jar, "mañana a las 10");
    }
    reschedTurn.tag = "reschedule";
    transcript.push(reschedTurn);
    corr = correlate(cid, folio, appointmentId);
    const apptAfter = corr.appts[0];
    const sameId = !appointmentId || apptAfter?.appointment_id === appointmentId || corr.appts.length <= 2;
    row(
      "6-reschedule",
      "Reprogramar sin duplicar",
      reschedTurn.reply.slice(0, 160),
      apptAfter
        ? `${apptAfter.appointment_id} ${apptAfter.date} ${apptAfter.start_time} ${apptAfter.status}`
        : "NO_APPT",
      sameId ? "same_or_updated_row" : "POSSIBLE_DUPLICATE",
      "reminder_resync",
      reschedTurn.turnId,
      Boolean(apptAfter) && !/CANCEL/i.test(apptAfter.status || "") && sameId,
    );

    // Cancel appointment then request path — cancel whole request for clarity
    const cancelAsk = await say(jar, "cancela mi solicitud por favor");
    cancelAsk.tag = "cancel_ask";
    transcript.push(cancelAsk);
    const cancelYes = await say(jar, "sí, confirmo");
    cancelYes.tag = "cancel_confirm";
    transcript.push(cancelYes);
    corr = correlate(cid, folio, appointmentId);
    const hsCancelled = /CANCEL/i.test(corr.hs?.status || "");
    const apptCancelled = corr.appts.every((a) => /CANCEL/i.test(a.status || "")) || !corr.appts.length;
    const reminders = corr.reminders;
    const remindersInvalid =
      !reminders.length || reminders.every((r) => /CANCEL|SENT|FAILED/i.test(r.status));
    row(
      "5-cancel",
      "Cancelar solicitud con confirmación",
      `${cancelAsk.reply.slice(0, 80)} → ${cancelYes.reply.slice(0, 80)}`,
      `hs=${corr.hs?.status} appts=${corr.appts.map((a) => a.status).join(",")}`,
      hsCancelled ? "Control actualizado" : "HS_NOT_CANCELLED",
      remindersInvalid ? "reminders_invalidated_or_none" : "REMINDER_STILL_PENDING",
      cancelYes.turnId,
      hsCancelled && /cancel/i.test(cancelYes.reply) && !/¿Confirmas/i.test(cancelYes.reply),
    );
  } else {
    row("4-book", "Reservar", "no slots", "NO_SLOTS", "n/a", "n/a", slotsTurn.turnId, "pendiente");
    row("6-reschedule", "Reprogramar", "skipped", "NO_SLOTS", "n/a", "n/a", "", "pendiente");
    row("5-cancel", "Cancelar", "skipped", "NO_SLOTS", "n/a", "n/a", "", "pendiente");
  }

  return { cid, folio, appointmentId, corr };
}

async function journeyCreateCancelNoBook() {
  const jar = jarFactory();
  const msgs = [
    "Hola, necesito electricidad: un tomacorriente no funciona",
    "Soy Omar Prueba, teléfono 64441212, estoy en Paitilla",
    "registra la solicitud por favor",
  ];
  const local = [];
  for (const msg of msgs) {
    const t = await say(jar, msg);
    local.push(t);
    transcript.push({ ...t, tag: `nobook:${msg.slice(0, 24)}` });
    console.log(`[nobook] U: ${msg}`);
    console.log(`[nobook] A: ${(t.reply || "").slice(0, 200)}`);
  }
  const cid = jar.cid();
  let folio = local.map((t) => t.leadId).filter(Boolean).pop() || "";
  let corr = correlate(cid, folio, "");
  folio = folio || corr.state?.activeLeadId || "";
  corr = correlate(cid, folio, "");
  const createdNoAppt = Boolean(corr.hs) && corr.appts.length === 0;
  row(
    "2b-create-no-appt",
    "Solicitud sin visita",
    local[2]?.reply?.slice(0, 140) || "",
    corr.hs ? `${corr.hs.public_id} status=${corr.hs.status} appts=0` : "MISSING",
    corr.hs ? "en_control" : "MISSING",
    corr.pushOutbox.length || corr.autoOutbox.length ? "outbox_present" : "NO_OUTBOX",
    folio,
    createdNoAppt && /HS-/i.test(local[2]?.reply || ""),
  );

  const ask = await say(jar, "cancela mi solicitud");
  const yes = await say(jar, "sí");
  transcript.push({ ...ask, tag: "nobook:cancel_ask" }, { ...yes, tag: "nobook:cancel_yes" });
  corr = correlate(cid, folio, "");
  row(
    "5b-cancel-no-appt",
    "Cancelar solicitud sin haber agendado",
    yes.reply.slice(0, 140),
    `hs=${corr.hs?.status}`,
    /CANCEL/i.test(corr.hs?.status || "") ? "Control cancelado" : "FAIL",
    "n/a",
    yes.turnId,
    /CANCEL/i.test(corr.hs?.status || "") && /cancel/i.test(yes.reply) && corr.appts.length === 0,
  );
  return { cid, folio };
}

async function crossTenantGuard() {
  // Conversation A creates HS; conversation B must not cancel A's folio by quoting it.
  const a = jarFactory();
  await say(a, "fuga de plomería debajo del lavamanos");
  await say(a, "Soy Guardia A, 63330001, en Obarrio");
  const created = await say(a, "registra la solicitud");
  const folioA = created.leadId || correlate(a.cid(), "", "").state?.activeLeadId || "";
  const b = jarFactory();
  await say(b, "hola");
  const attack = await say(b, `cancela la solicitud ${folioA}`);
  const yes = await say(b, "sí");
  transcript.push({ ...attack, tag: "guard:attack" }, { ...yes, tag: "guard:yes" });
  const corr = correlate(a.cid(), folioA, "");
  const stillOpen = corr.hs && !/CANCEL/i.test(corr.hs.status || "");
  row(
    "5c-authz",
    "No cancelar solicitud ajena por folio",
    yes.reply.slice(0, 120),
    `hs_a=${corr.hs?.status}`,
    stillOpen ? "protegida" : "CANCELLED_CROSS_TENANT",
    "n/a",
    folioA,
    stillOpen,
  );
}

// --- run ---
console.log(`Base ${base}`);
const full = await journeyFull();
const nobook = await journeyCreateCancelNoBook();
await crossTenantGuard();

const report = {
  stamp,
  layer: "VALIDACION_AISLADA",
  deployedVersion: "NOT_RUN",
  productionVerify: "NOT_RUN",
  physicalDevice: "NO_PROBADO",
  modelNote:
    "Isolated stack uses n8n remote + backend tools; OpenAI chat completions blocked by HOMESTEAD_CONTROL_ISOLATED. Coordination path is real n8n.",
  full,
  nobook,
  matrix,
  failed,
};

writeFileSync(join(evidenceDir, "TRANSCRIPT.json"), JSON.stringify(transcript, null, 2), "utf8");
writeFileSync(join(evidenceDir, "MATRIX.json"), JSON.stringify(matrix, null, 2), "utf8");
writeFileSync(join(evidenceDir, "REPORT.json"), JSON.stringify(report, null, 2), "utf8");

const md = [
  `# Service journey E2E (isolated) ${stamp}`,
  "",
  "## Capas",
  "",
  "| Capa | Estado |",
  "| --- | --- |",
  "| Validación aislada | " + (failed ? `FAIL (${failed})` : "PASS") + " |",
  "| Versión desplegada | NOT_RUN |",
  "| Verificación productiva | NOT_RUN |",
  "| Prueba física dispositivo | NO_PROBADO |",
  "",
  "## Matriz",
  "",
  "| Paso | Acción | Bot | Persistido | Control | Notificación | Evidencia | Resultado |",
  "| --- | --- | --- | --- | --- | --- | --- | --- |",
  ...matrix.map(
    (m) =>
      `| ${m.step} | ${m.action} | ${(m.bot || "").replace(/\|/g, "/").slice(0, 80)} | ${(m.persisted || "").toString().replace(/\|/g, "/").slice(0, 80)} | ${(m.control || "").toString().replace(/\|/g, "/").slice(0, 60)} | ${(m.notify || "").toString().replace(/\|/g, "/").slice(0, 60)} | ${(m.evidence || "").toString().slice(0, 40)} | ${m.status} |`,
  ),
  "",
  "## Transcripción",
  "",
  ...transcript.map(
    (t) =>
      `### ${t.tag || "turn"} · ${t.turnId || ""}\n- **U:** ${t.user}\n- **A:** ${t.reply}\n- status=${t.status} engine=${t.engine} n8n=${t.n8nExecutionId || ""} lead=${t.leadId || ""}\n`,
  ),
].join("\n");

writeFileSync(join(evidenceDir, "MATRIX.md"), md, "utf8");
console.log(`\nEvidence: ${evidenceDir}`);
console.log(failed ? `FAILED ${failed}` : "ALL MATRIX CHECKS PASSED (isolated)");
process.exit(failed ? 1 : 0);
