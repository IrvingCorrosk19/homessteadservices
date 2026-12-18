/**
 * Directed HTTP: after cancel-prepare, "no" must not cancel appointment/request.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";

const base = process.env.CONCIERGE_BASE_URL || "http://127.0.0.1:3095";
const dataDir = process.env.DATA_DIR || "data/agent-dev";
const OUT =
  process.env.OUT_DIR || "docs/auditoria-homestead-app/evidence/deploy-candidate-eef0bfb";
mkdirSync(OUT, { recursive: true });

let cookie = "";
const transcript = [];
const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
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
  const row = { user: text, reply: json.reply || "", requestCard: json.requestCard || null };
  transcript.push(row);
  console.log("USER:", text);
  console.log("ASSISTANT:", String(row.reply).slice(0, 180));
  return row;
}

const phone = `6563${String(Date.now()).slice(-4)}`;
await say("Hola, tengo una fuga en el lavamanos");
await say(`Soy Negativa Test, teléfono ${phone}, vivo en San Francisco apto 1`);
await say("¿Qué horarios tienen disponibles?");
const offer = transcript[transcript.length - 1]?.reply || "";
const pick = /4:00\s*p/i.test(offer)
  ? "Me sirve 4:00 p. m."
  : /6:00\s*p/i.test(offer)
    ? "Me sirve 6:00 p. m."
    : "Me sirve la opción 1";
await say(pick);

const cid = cookie.replace(/^hs_cid=/, "").split(";")[0];
const db = new Database(join(dataDir, "homestead.sqlite"));
const conv = db.prepare(`SELECT state_json FROM concierge_conversations WHERE id = ?`).get(cid);
const state = JSON.parse(conv?.state_json || "{}");
const leadId = state.activeLeadId || "";
const apptId = state.appointmentId || "";
check("seed_booked", Boolean(leadId && apptId), { leadId, apptId });

await say("Quiero cancelar solo la cita");
const denyTurn = await say("no");
const appt = db.prepare(`SELECT status FROM revenue_appointments WHERE appointment_id = ?`).get(apptId);
const req = db.prepare(`SELECT status FROM service_requests WHERE public_id = ?`).get(leadId);
db.close();

check(
  "deny_appt_still_confirmed",
  String(appt?.status || "") === "CONFIRMED",
  appt?.status,
);
check("deny_request_not_cancelled", !/CANCELLED/i.test(String(req?.status || "")), req?.status);
check(
  "deny_reply_not_cancelled_claim",
  !/cancelad[ao] exitosamente|ha sido cancelad/i.test(denyTurn.reply || ""),
  denyTurn.reply.slice(0, 160),
);

const payload = { ok: checks.every((c) => c.ok), layer: "http+db", leadId, apptId, checks, transcript };
writeFileSync(join(OUT, "verify-cancel-deny-http.json"), JSON.stringify(payload, null, 2));
console.log(JSON.stringify({ ok: payload.ok, failed: checks.filter((c) => !c.ok).map((c) => c.name) }, null, 2));
process.exit(payload.ok ? 0 : 1);
