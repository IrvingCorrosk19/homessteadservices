/**
 * Real chat endpoint: book/reschedule persists, then REPLY_AFTER_PERSIST_FAILURE
 * aborts reply generation. Asserts recovery text + single appointment + no dupe on retry.
 */
import { writeFileSync, mkdirSync, unlinkSync, existsSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";

const base = process.env.CONCIERGE_BASE_URL || "http://127.0.0.1:3095";
const dataDir = process.env.DATA_DIR || "data/agent-dev";
const OUT =
  process.env.OUT_DIR || "docs/auditoria-homestead-app/evidence/browser-e2e-widget-remote";
mkdirSync(OUT, { recursive: true });
const injectFile = join(dataDir, ".concierge-test-inject");
const dbPath = join(dataDir, "homestead.sqlite");

let cookie = "";
const transcript = [];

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
  const row = { user: text, status: res.status, reply: json.reply || json.error || "", requestCard: json.requestCard };
  transcript.push(row);
  console.log("USER:", text);
  console.log("ASSISTANT:", String(row.reply).slice(0, 240));
  return row;
}

clearInject();
const phone = `6511${String(Date.now()).slice(-4)}`;
await say("Hola, tengo una fuga en el fregadero");
await say(`Soy Nora Recovery, teléfono ${phone}, estoy en Costa del Este apto 2B`);
await say("¿Qué horarios tienen hoy o mañana?");
const offer = transcript[transcript.length - 1]?.reply || "";
const offerHit = offer.match(/(\d{1,2}):(\d{2})\s*([ap])\.\s*m\./i);
const pick = offerHit
  ? `Me sirve ${offerHit[1]}:${offerHit[2]} ${offerHit[3].toLowerCase() === "p" ? "p. m." : "a. m."}`
  : "Me sirve la opción 1";

setInject("REPLY_AFTER_PERSIST_FAILURE");
const bookTurn = await say(pick);
clearInject();

const cid = cookie.replace(/^hs_cid=/, "").split(";")[0];
const db = new Database(dbPath);
const conv = db.prepare(`SELECT state_json FROM concierge_conversations WHERE id = ?`).get(cid);
let state = {};
try {
  state = JSON.parse(conv?.state_json || "{}");
} catch {
  state = {};
}
const apptId = state.appointmentId || "";
const leadId = state.activeLeadId || "";
const appts = leadId
  ? db
      .prepare(
        `SELECT appointment_id, date, start_time, status FROM revenue_appointments
         WHERE lead_id = ? AND status IN ('CONFIRMED','RESCHEDULED','PROPOSED','REQUESTED')`,
      )
      .all(leadId)
  : [];
const appt = apptId
  ? db
      .prepare(
        `SELECT appointment_id, date, start_time, status FROM revenue_appointments WHERE appointment_id = ?`,
      )
      .get(apptId)
  : appts[0];

const reply = String(bookTurn.reply || "");
const when = appt ? `${appt.date} ${appt.start_time}` : "";
const checks = {
  persisted: Boolean(appt) && ["CONFIRMED", "RESCHEDULED"].includes(appt.status),
  replyHasWhen: Boolean(when) && reply.includes(appt.start_time),
  noRetryAsk: !/reintent/i.test(reply) && (/no hace falta repetir/i.test(reply) || /ya qued[oó] guardado/i.test(reply)),
  singleAppt: appts.length === 1,
  injectPath: /openai_reply_after_persist|guardado|visita quedó/i.test(reply) || bookTurn.status === 200,
};

// Retry a benign follow-up — must not create a second appointment
const follow = await say("ok gracias, solo confirmo que quedó");
const apptsAfter = leadId
  ? db
      .prepare(
        `SELECT appointment_id FROM revenue_appointments
         WHERE lead_id = ? AND status IN ('CONFIRMED','RESCHEDULED','PROPOSED','REQUESTED')`,
      )
      .all(leadId)
  : [];
checks.noDuplicateOnRetry = apptsAfter.length === 1 && apptsAfter[0].appointment_id === appt?.appointment_id;

// Unit guard: cancelled appt must not use preferred as live when
const { buildConfirmedRecovery } = await import("../src/lib/concierge/agent-turn.ts");
const { createAppointment, setAppointmentStatus } = await import("../src/lib/revenue-store.ts");
// Use a throwaway: if we mark current cancelled temporarily — better seed separate
const { startConcierge } = await import("../src/lib/concierge-engine.ts");
const { getConversation, touchConversation } = await import("../src/lib/concierge-store.ts");
const { toolUpsertRequest } = await import("../src/lib/concierge/business-tools.ts");
const tag = String(Date.now()).slice(-6);
const c2 = startConcierge("127.0.0.1", { test: `rec-pref-${tag}` });
touchConversation(c2, {
  state: {
    ...getConversation(c2).state,
    primaryService: "plumbing",
    problem: `pref guard ${tag}`,
    name: "Pref Guard",
    phone: `6512${tag.slice(-4)}`,
    phoneE164: `+5076512${tag.slice(-4)}`,
    contactStatus: "VALID",
    location: "Bethania",
    propertyType: "house",
    preferredDate: "2026-12-01",
    preferredTime: "11:00",
  },
});
const lead2 = String((await toolUpsertRequest(c2, `pref ${tag}`)).data?.publicId || "");
const deadId = createAppointment(lead2, "2026-12-01", "11:00", "CONFIRMED", { source: "CHAT", notes: "dead" });
setAppointmentStatus(deadId, "CANCELLED");
touchConversation(c2, {
  state: {
    ...getConversation(c2).state,
    activeLeadId: lead2,
    appointmentId: deadId,
    preferredDate: "2026-12-01",
    preferredTime: "11:00",
  },
});
const bad = buildConfirmedRecovery(c2, [{ name: "reschedule", ok: true }]);
checks.noPreferredAsLive =
  !bad.appointmentId && !bad.appointmentWhen && bad.bookedOrRescheduled === false;

db.close();
const ok = Object.values(checks).every(Boolean);
const payload = {
  ok,
  checks,
  when,
  appt,
  apptsCount: appts.length,
  apptsAfterCount: apptsAfter.length,
  bookReply: reply,
  followReply: String(follow.reply || "").slice(0, 200),
  conversationId: cid,
  leadId,
  inject: "REPLY_AFTER_PERSIST_FAILURE",
  transcript,
};
writeFileSync(join(OUT, "verify-recovery-via-endpoint.json"), JSON.stringify(payload, null, 2));
console.log(JSON.stringify({ ok, checks, when, appts: appts.length }, null, 2));
process.exit(ok ? 0 : 1);
