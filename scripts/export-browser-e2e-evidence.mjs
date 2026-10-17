/**
 * Export full turn transcript + correlation for browser E2E widget remote journey.
 */
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const convId = process.argv[2] || "845f7631-6463-41c8-965c-565b4f66f4c6";
const outDir =
  process.argv[3] || "docs/auditoria-homestead-app/evidence/browser-e2e-widget-remote";
const db = new Database("data/agent-dev/homestead.sqlite", { readonly: true });

const turns = db
  .prepare(
    `SELECT turn_id, conversation_id, message_id, engine, status, state_version,
            user_text, reply_json, error_code, idempotency_key, created_at, completed_at
     FROM concierge_turns WHERE conversation_id = ? ORDER BY created_at ASC`,
  )
  .all(convId);

const requests = db
  .prepare(
    `SELECT public_id, name, phone, status, service, conversation_id, created_at, updated_at, message
     FROM service_requests WHERE conversation_id = ? ORDER BY created_at ASC`,
  )
  .all(convId);

const appts = db
  .prepare(
    `SELECT appointment_id, lead_id, date, start_time, status, assigned_to, version, created_at
     FROM revenue_appointments
     WHERE lead_id IN (SELECT public_id FROM service_requests WHERE conversation_id = ?)
     ORDER BY created_at ASC`,
  )
  .all(convId);

const reminders = db
  .prepare(
    `SELECT reminder_id, appointment_id, status, fire_at, offset_label, revision_key, created_at
     FROM control_push_reminders
     WHERE appointment_id IN (
       SELECT appointment_id FROM revenue_appointments
       WHERE lead_id IN (SELECT public_id FROM service_requests WHERE conversation_id = ?)
     )
     ORDER BY created_at ASC`,
  )
  .all(convId);

const outbox = db
  .prepare(
    `SELECT event_id, event_type, status, attempts, idempotency_key, created_at, delivered_at, last_error, payload_json
     FROM control_push_outbox
     WHERE payload_json LIKE '%HS-2026-000013%'
        OR payload_json LIKE '%HS-2026-000014%'
        OR payload_json LIKE '%HS-2026-000015%'
        OR payload_json LIKE '%HA-4507c3ec%'
     ORDER BY created_at ASC`,
  )
  .all();

const transcript = turns.map((t, i) => {
  let reply = {};
  try {
    reply = JSON.parse(t.reply_json || "{}");
  } catch {
    reply = { raw: t.reply_json };
  }
  return {
    seq: i + 1,
    at: t.created_at,
    completedAt: t.completed_at,
    turnId: t.turn_id,
    stateVersion: t.state_version,
    engine: t.engine,
    status: t.status,
    user: t.user_text,
    assistant: reply.reply || "",
    leadId: reply.leadId || "",
    requestCard: reply.requestCard || null,
    n8nExecutionId: reply.n8nExecutionId || reply.correlation?.n8nExecutionId || "",
    toolsExecuted: reply.agentTrace?.toolsExecuted || [],
    model: reply.agentTrace?.model || "",
    promptHash: reply.promptHash || reply.agentTrace?.promptHash || "",
  };
});

const correlation = {
  conversationId: convId,
  requests: requests.map((r) => ({
    publicId: r.public_id,
    service: r.service,
    status: r.status,
    createdAt: r.created_at,
  })),
  appointments: appts,
  reminders,
  outbox: outbox.map((o) => ({
    eventId: o.event_id,
    eventType: o.event_type,
    status: o.status,
    attempts: o.attempts,
    idempotencyKey: o.idempotency_key,
    createdAt: o.created_at,
    deliveredAt: o.delivered_at,
    lastError: o.last_error,
  })),
  turns: transcript.map((t) => ({
    seq: t.seq,
    turnId: t.turnId,
    n8nExecutionId: t.n8nExecutionId,
    user: t.user.slice(0, 80),
    leadId: t.leadId,
    tools: t.toolsExecuted.map((x) => `${x.name}:${x.ok ? "ok" : "fail"}`),
  })),
};

fs.mkdirSync(path.join(outDir, "TRANSCRIPCIONES"), { recursive: true });
fs.mkdirSync(path.join(outDir, "CORRELACION"), { recursive: true });
fs.writeFileSync(
  path.join(outDir, "TRANSCRIPCIONES", "browser-full.json"),
  JSON.stringify({ conversationId: convId, exportedAt: new Date().toISOString(), turns: transcript }, null, 2),
);
fs.writeFileSync(
  path.join(outDir, "CORRELACION", "conversation-hs-appt-outbox.json"),
  JSON.stringify(correlation, null, 2),
);
fs.writeFileSync(
  path.join(outDir, "verify-final-requests.json"),
  JSON.stringify({ requests, appointments: appts, reminders }, null, 2),
);
console.log(
  JSON.stringify(
    {
      turns: transcript.length,
      requests: requests.length,
      appointments: appts.length,
      outbox: outbox.length,
      outDir,
    },
    null,
    2,
  ),
);
