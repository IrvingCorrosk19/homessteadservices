/**
 * Real admin HTTP: login session → PATCH assign op:2 → pending reminder.
 * Also asserts unauthorized reject without session.
 */
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import Database from "better-sqlite3";

const base = process.env.CONCIERGE_BASE_URL || "http://127.0.0.1:3095";
const dataDir = process.env.DATA_DIR || "data/agent-dev";
const OUT =
  process.env.OUT_DIR || "docs/auditoria-homestead-app/evidence/browser-e2e-widget-remote";
mkdirSync(OUT, { recursive: true });

function loadAdminPassword() {
  if (process.env.ADMIN_PASSWORD) return process.env.ADMIN_PASSWORD;
  const text = readFileSync(".env.local", "utf8");
  const matches = [...text.matchAll(/^ADMIN_PASSWORD=(.+)$/gm)].map((m) => m[1].trim());
  // Prefer lab password used by the isolated Next process when multiple lines exist.
  return matches.find((p) => p === "e2e-local-admin-2026") || matches[matches.length - 1] || "";
}

function cookieHeader(res) {
  const set = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  return set
    .map((c) => c.split(";")[0])
    .filter(Boolean)
    .join("; ");
}

process.env.DATA_DIR = dataDir;
process.env.CONTROL_PUSH_ENABLED = "true";
process.env.CONTROL_PUSH_SUBJECT_ID = process.env.CONTROL_PUSH_SUBJECT_ID || "op:2";
process.env.CONTROL_PUSH_ASSIGNEE_ALIASES =
  process.env.CONTROL_PUSH_ASSIGNEE_ALIASES || "op:2,Irving CORRO,Irvin";

const { startConcierge } = await import("../src/lib/concierge-engine.ts");
const { getConversation, touchConversation } = await import("../src/lib/concierge-store.ts");
const { toolUpsertRequest } = await import("../src/lib/concierge/business-tools.ts");
const { createAppointment } = await import("../src/lib/revenue-store.ts");

const tag = randomBytes(2).toString("hex");
const phone = `6500${String(1000 + (parseInt(tag, 16) % 8000)).padStart(4, "0")}`.slice(0, 8);
const convId = startConcierge("127.0.0.1", { test: `admin-http-${tag}` });
touchConversation(convId, {
  state: {
    ...getConversation(convId).state,
    primaryService: "plumbing",
    service: "plumbing",
    problem: `admin http ${tag}`,
    name: `AdminHttp ${phone.slice(-4)}`,
    phone,
    phoneE164: `+507${phone}`,
    contactStatus: "VALID",
    location: "Punta Pacífica",
    propertyType: "house",
    bookingIntent: true,
  },
});
const leadId = String((await toolUpsertRequest(convId, `admin http ${tag}`)).data?.publicId || "");
// Unique slot to avoid idx_rev_appt_open_slot collisions across runs
const day = 10 + (parseInt(tag, 16) % 18);
const hour = 8 + (parseInt(tag, 16) % 10);
const date = `2026-11-${String(day).padStart(2, "0")}`;
const time = `${String(hour).padStart(2, "0")}:00`;
const apptId = createAppointment(leadId, date, time, "CONFIRMED", {
  source: "CHAT",
  notes: `admin http ${tag}`,
});
if (!apptId) {
  writeFileSync(
    join(OUT, "verify-admin-assign-http.json"),
    JSON.stringify({ ok: false, error: "createAppointment_failed", leadId, date, time }, null, 2),
  );
  console.error("createAppointment failed", { leadId, date, time });
  process.exit(1);
}

const unauth = await fetch(`${base}/api/admin/appointments/${apptId}`, {
  method: "PATCH",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ action: "assign", assignedTo: "op:2" }),
});
const unauthJson = await unauth.json().catch(() => ({}));

const password = loadAdminPassword();
const login = await fetch(`${base}/api/admin/login`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ password }),
});
const loginJson = await login.json().catch(() => ({}));
const sessionCookie = cookieHeader(login);

const csrfRes = await fetch(`${base}/api/admin/control/session`, {
  headers: { cookie: sessionCookie },
});
const csrfJson = await csrfRes.json().catch(() => ({}));
const csrf = String(csrfJson.csrf || "");

const assign = await fetch(`${base}/api/admin/appointments/${apptId}`, {
  method: "PATCH",
  headers: {
    "content-type": "application/json",
    cookie: sessionCookie,
    "x-csrf-token": csrf,
  },
  body: JSON.stringify({ action: "assign", assignedTo: "op:2" }),
});
const assignJson = await assign.json().catch(() => ({}));

const db = new Database(join(dataDir, "homestead.sqlite"), { readonly: true });
const appt = db
  .prepare(`SELECT appointment_id, assigned_to, status FROM revenue_appointments WHERE appointment_id = ?`)
  .get(apptId);
const pending = db
  .prepare(
    `SELECT reminder_id, status, subject_id FROM control_push_reminders
     WHERE appointment_id = ? AND status = 'PENDING' ORDER BY created_at DESC LIMIT 1`,
  )
  .get(apptId);
db.close();

const checks = {
  unauthRejected: unauth.status === 401 || unauth.status === 403,
  loginOk: login.status === 200 && loginJson.ok === true && Boolean(sessionCookie),
  csrfOk: Boolean(csrf),
  assignOk: assign.status === 200 && assignJson.ok === true,
  assigneeOp2: appt?.assigned_to === "op:2",
  reminderPending: Boolean(pending) && pending.subject_id === "op:2",
};

const payload = {
  ok: Object.values(checks).every(Boolean),
  checks,
  unauthStatus: unauth.status,
  assignStatus: assign.status,
  apptId,
  leadId,
  appt,
  pending,
  adminPath: "POST /api/admin/login → GET /api/admin/control/session → PATCH /api/admin/appointments/:id {action:assign,assignedTo:op:2}",
};
writeFileSync(join(OUT, "verify-admin-assign-http.json"), JSON.stringify(payload, null, 2));
console.log(JSON.stringify({ ok: payload.ok, checks, unauth: unauth.status, assign: assign.status }, null, 2));
process.exit(payload.ok ? 0 : 1);
