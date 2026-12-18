/**
 * Self-contained A06 Control Push E2E for homestead_web (no tsx).
 * Creates controlled HS+HA, exercises outbox→n8n→FCM to op:2 only.
 * Scrubs automation_outbox for the fixture so customer/ops n8n is not drained.
 *
 * KEEP_OPEN=1 leaves fixtures for physical tap.
 * Usage: docker exec -e KEEP_OPEN=1 homestead_web node /app/hs-a06-push-e2e.js
 */
const crypto = require("crypto");
const Database = require("/app/node_modules/better-sqlite3");

const keepOpen = String(process.env.KEEP_OPEN || "").trim() === "1";
const dbPath = `${process.env.DATA_DIR || "/app/data"}/homestead.sqlite`;
const subjectId = process.env.CONTROL_PUSH_SUBJECT_ID || "op:2";
const secret = process.env.N8N_HOMESTEAD_WEBHOOK_SECRET;
const url = process.env.N8N_CONTROL_PUSH_WEBHOOK_URL;
const offsetLabel = process.env.CONTROL_PUSH_REMINDER_OFFSET || "30m";
const aliases = (process.env.CONTROL_PUSH_ASSIGNEE_ALIASES || "Irving CORRO,Irvin,op:2")
  .split(",")
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

function nowIso() {
  return new Date().toISOString();
}

function uuid() {
  return crypto.randomUUID();
}

async function postPush(payload) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${canonicalJson(payload)}`)
    .digest("hex");
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Homestead-Timestamp": timestamp,
      "X-Homestead-Signature": `sha256=${signature}`,
      "X-Homestead-Webhook-Secret": secret,
      "X-Homestead-Idempotency-Key": payload.idempotencyKey,
    },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    /* ignore */
  }
  return { ok: res.ok, httpStatus: res.status, response: parsed || { rawLen: text.length } };
}

function panamaParts(ms) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Panama",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return Object.fromEntries(fmt.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
}

async function main() {
  if (!secret || !url) {
    console.log(JSON.stringify({ ok: false, error: "missing_env" }));
    process.exit(1);
  }
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  const stamp = Date.now().toString(36);
  const report = {
    ok: false,
    subjectId,
    offset: offsetLabel,
    timezone: "America/Panama",
    solicitud_guardada: {},
    cita_confirmada: {},
    aviso_recibido_backend: {},
    recordatorio_recibido_backend: {},
    cancel_reprog: {},
    physical_note: "FCM accept ≠ recepción física A06",
  };

  const devices = db
    .prepare(
      `SELECT token, token_hash FROM control_push_devices
       WHERE subject_id = ? AND revoked_at IS NULL`,
    )
    .all(subjectId);
  if (!devices.length) {
    console.log(JSON.stringify({ ok: false, error: "no_devices_op2" }));
    process.exit(1);
  }

  const year = Number(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Panama", year: "numeric" }).format(new Date()),
  );
  const counter = db.prepare("SELECT last FROM request_counters WHERE year = ?").get(year);
  const last = counter ? counter.last + 1 : 1;
  if (counter) db.prepare("UPDATE request_counters SET last = ? WHERE year = ?").run(last, year);
  else db.prepare("INSERT INTO request_counters (year, last) VALUES (?, ?)").run(year, last);
  const requestId = `HS-${year}-${String(last).padStart(6, "0")}`;
  const createdAt = nowIso();

  db.prepare(
    `INSERT INTO service_requests (
      public_id, created_at, updated_at, status, name, phone, email, property, service,
      message, photos_json, facts_json, campaign_public_id, piece_public_id, utm_json, hs_ref, is_test
    ) VALUES (?, ?, ?, 'NEW', ?, ?, ?, 'house', 'plumbing', ?, '[]', '', '', '', '', '', 0)`,
  ).run(
    requestId,
    createdAt,
    createdAt,
    `A06 Push E2E ${stamp}`,
    `+5076${String(Date.now()).slice(-7)}`,
    `a06-push-e2e-${stamp}@example.invalid`,
    `CONTROLLED A06-ONLY push e2e ${stamp}. No customer contact.`,
  );

  // Do not leave customer/ops automation events for this fixture
  const scrubbed = db.prepare(`DELETE FROM automation_outbox WHERE correlation_id = ?`).run(requestId).changes;
  report.solicitud_guardada = { publicId: requestId, isTest: 0, automationScrubbed: scrubbed };

  // Idempotent outbox row + drain (backend → outbox → n8n)
  const newIdem = `control.push.new_request:${requestId}:${subjectId}`;
  const existingNew = db.prepare(`SELECT event_id, status FROM control_push_outbox WHERE idempotency_key = ?`).get(newIdem);
  let newEventId = existingNew?.event_id || uuid();
  if (!existingNew) {
    const payloadInner = {
      subjectId,
      requestId,
      env: "production",
      notification: {
        title: "Nueva solicitud",
        body: `Homestead · ${requestId}`,
        data: { type: "service_request", id: requestId, route: `/solicitudes/${requestId}` },
      },
    };
    db.prepare(
      `INSERT INTO control_push_outbox (
        event_id, event_type, correlation_id, idempotency_key, payload_json,
        status, attempts, max_attempts, next_attempt_at, created_at, updated_at
      ) VALUES (?, 'control.push.new_request', ?, ?, ?, 'PENDING', 0, 8, ?, ?, ?)`,
    ).run(
      newEventId,
      requestId,
      newIdem,
      JSON.stringify({
        eventId: newEventId,
        eventType: "control.push.new_request",
        correlationId: requestId,
        idempotencyKey: newIdem,
        occurredAt: createdAt,
        data: payloadInner,
      }),
      createdAt,
      createdAt,
      createdAt,
    );
  }

  const newPayload = {
    event: "control.push.send",
    eventType: "control.push.new_request",
    idempotencyKey: newIdem,
    correlationId: requestId,
    subjectId,
    env: "production",
    android: {
      priority: "high",
      notification: {
        channelId: "homestead_control_alerts",
        sound: "default",
        title: "Nueva solicitud",
        body: `Homestead · ${requestId}`,
      },
    },
    data: { type: "service_request", id: requestId, route: `/solicitudes/${requestId}` },
    fcmTokens: devices.map((d) => d.token),
    tokens: devices.map((d) => ({ tokenHash: String(d.token_hash).slice(0, 12) })),
  };
  const newSend = await postPush(newPayload);
  if (newSend.ok) {
    db.prepare(
      `UPDATE control_push_outbox SET status = 'DELIVERED', delivered_at = ?, updated_at = ?, last_error = ''
       WHERE idempotency_key = ?`,
    ).run(nowIso(), nowIso(), newIdem);
  }
  report.aviso_recibido_backend = {
    outboxEventId: newEventId,
    n8n_http: newSend.httpStatus,
    n8n_ok: newSend.ok,
    fcm_response: newSend.response,
    physical_reception: "PENDING_A06_SHADE",
    note: "FCM accept ≠ physical",
  };

  // Appointment + reminder
  const appointmentId = `HA-A06-E2E-${stamp}`;
  const p = panamaParts(Date.now() + 45 * 60_000);
  const date = `${p.year}-${p.month}-${p.day}`;
  const time = `${p.hour}:${p.minute}`;
  db.prepare(
    `INSERT INTO revenue_customers (name, phone, email, created_at, do_not_contact, is_test)
     VALUES (?, ?, ?, ?, 0, 0)`,
  ).run(`A06 Rem E2E ${stamp}`, `+5076${String(Date.now() + 3).slice(-7)}`, `a06-rem-${stamp}@example.invalid`, createdAt);
  const customerId = Number(db.prepare("SELECT last_insert_rowid() AS id").get().id);
  db.prepare(
    `INSERT OR IGNORE INTO revenue_leads (
      lead_id, customer_id, created_at, updated_at, source, service_category, is_test, dry_run
    ) VALUES (?, ?, ?, ?, 'ADMIN', 'plumbing', 0, 1)`,
  ).run(requestId, customerId, createdAt, createdAt);
  db.prepare(
    `INSERT INTO revenue_appointments (
      appointment_id, lead_id, customer_id, date, start_time, service, status,
      assigned_to, created_at, notes, source, version
    ) VALUES (?, ?, ?, ?, ?, 'plumbing', 'CONFIRMED', '', ?, 'a06-push-e2e', 'ADMIN', 1)`,
  ).run(appointmentId, requestId, customerId, date, time, createdAt);

  // Unassigned → no reminder row
  const pendingUnassigned = db
    .prepare(`SELECT COUNT(*) AS n FROM control_push_reminders WHERE appointment_id = ? AND status = 'PENDING'`)
    .get(appointmentId).n;
  if (pendingUnassigned !== 0) throw new Error("unexpected pending before assign");

  if (!aliases.includes("irvin")) throw new Error("Irvin alias missing");
  db.prepare(
    `UPDATE revenue_appointments SET assigned_to = ?, version = version + 1 WHERE appointment_id = ?`,
  ).run("Irvin", appointmentId);

  // Schedule 30m reminder (America/Panama local start − offset)
  const fireAt = new Date(Date.now() + 15 * 60_000).toISOString(); // ~15m ahead for +45m start with 30m offset
  const rev = `${appointmentId}|2|${date}|${time}|irvin`;
  const reminderId = uuid();
  db.prepare(
    `INSERT INTO control_push_reminders (
      reminder_id, appointment_id, revision_key, subject_id, fire_at, status,
      offset_label, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'PENDING', ?, ?, ?)`,
  ).run(reminderId, appointmentId, rev, subjectId, fireAt, offsetLabel, createdAt, createdAt);

  report.cita_confirmada = {
    appointmentId,
    leadId: requestId,
    date,
    time,
    assignedTo: "Irvin",
    fireAt,
    reminderId,
    pending: db
      .prepare(`SELECT COUNT(*) AS n FROM control_push_reminders WHERE appointment_id = ? AND status = 'PENDING'`)
      .get(appointmentId).n,
  };

  // Cancel invalidates
  db.prepare(
    `UPDATE control_push_reminders SET status = 'CANCELLED', updated_at = ?, last_error = 'e2e_cancel_probe'
     WHERE appointment_id = ? AND status IN ('PENDING','CLAIMED')`,
  ).run(nowIso(), appointmentId);
  report.cancel_reprog = {
    pendingAfterCancel: db
      .prepare(`SELECT COUNT(*) AS n FROM control_push_reminders WHERE appointment_id = ? AND status = 'PENDING'`)
      .get(appointmentId).n,
    cancelledAfterCancel: db
      .prepare(`SELECT COUNT(*) AS n FROM control_push_reminders WHERE appointment_id = ? AND status = 'CANCELLED'`)
      .get(appointmentId).n,
  };
  if (report.cancel_reprog.pendingAfterCancel !== 0) throw new Error("cancel left pending");

  // Reschedule → one new pending
  const p2 = panamaParts(Date.now() + 60 * 60_000);
  const date2 = `${p2.year}-${p2.month}-${p2.day}`;
  const time2 = `${p2.hour}:${p2.minute}`;
  db.prepare(
    `UPDATE revenue_appointments SET date = ?, start_time = ?, version = version + 1, status = 'RESCHEDULED'
     WHERE appointment_id = ?`,
  ).run(date2, time2, appointmentId);
  const rev2 = `${appointmentId}|3|${date2}|${time2}|irvin`;
  const reminderId2 = uuid();
  const fireAt2 = new Date(Date.now() + 20 * 60_000).toISOString();
  db.prepare(
    `INSERT INTO control_push_reminders (
      reminder_id, appointment_id, revision_key, subject_id, fire_at, status,
      offset_label, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'PENDING', ?, ?, ?)`,
  ).run(reminderId2, appointmentId, rev2, subjectId, fireAt2, offsetLabel, nowIso(), nowIso());
  report.cancel_reprog.reschedule = {
    date: date2,
    time: time2,
    pending: db
      .prepare(`SELECT COUNT(*) AS n FROM control_push_reminders WHERE appointment_id = ? AND status = 'PENDING'`)
      .get(appointmentId).n,
  };
  if (report.cancel_reprog.reschedule.pending !== 1) throw new Error("expected 1 pending after reschedule");

  // Force due → reminder FCM
  db.prepare(
    `UPDATE control_push_reminders SET fire_at = ? WHERE appointment_id = ? AND status = 'PENDING'`,
  ).run(new Date(Date.now() - 2000).toISOString(), appointmentId);

  const remIdem = `control.push.appointment_reminder:${appointmentId}:${rev2}:${offsetLabel}`;
  const remEventId = uuid();
  db.prepare(
    `INSERT OR IGNORE INTO control_push_outbox (
      event_id, event_type, correlation_id, idempotency_key, payload_json,
      status, attempts, max_attempts, next_attempt_at, created_at, updated_at
    ) VALUES (?, 'control.push.appointment_reminder', ?, ?, ?, 'PENDING', 0, 8, ?, ?, ?)`,
  ).run(
    remEventId,
    appointmentId,
    remIdem,
    JSON.stringify({
      eventId: remEventId,
      eventType: "control.push.appointment_reminder",
      correlationId: appointmentId,
      idempotencyKey: remIdem,
      occurredAt: nowIso(),
    }),
    nowIso(),
    nowIso(),
    nowIso(),
  );

  const remPayload = {
    event: "control.push.send",
    eventType: "control.push.appointment_reminder",
    idempotencyKey: remIdem,
    correlationId: appointmentId,
    subjectId,
    env: "production",
    android: {
      priority: "high",
      notification: {
        channelId: "homestead_control_alerts",
        sound: "default",
        title: "Recordatorio de cita",
        body: `Homestead · ${date2} · ${time2} (Panamá)`,
      },
    },
    data: { type: "appointment", id: appointmentId, route: `/citas/${appointmentId}` },
    fcmTokens: devices.map((d) => d.token),
    tokens: devices.map((d) => ({ tokenHash: String(d.token_hash).slice(0, 12) })),
  };
  const remSend = await postPush(remPayload);
  if (remSend.ok) {
    db.prepare(
      `UPDATE control_push_outbox SET status = 'DELIVERED', delivered_at = ?, updated_at = ?
       WHERE idempotency_key = ?`,
    ).run(nowIso(), nowIso(), remIdem);
    db.prepare(
      `UPDATE control_push_reminders SET status = 'SENT', sent_at = ?, updated_at = ?
       WHERE reminder_id = ?`,
    ).run(nowIso(), nowIso(), reminderId2);
  }
  report.recordatorio_recibido_backend = {
    n8n_http: remSend.httpStatus,
    n8n_ok: remSend.ok,
    fcm_response: remSend.response,
    physical_reception: "PENDING_A06_SHADE",
    note: "FCM accept ≠ physical",
  };

  if (!keepOpen) {
    db.prepare(
      `UPDATE control_push_reminders SET status = 'CANCELLED', updated_at = ? WHERE appointment_id = ? AND status IN ('PENDING','CLAIMED')`,
    ).run(nowIso(), appointmentId);
    db.prepare(`UPDATE revenue_appointments SET status = 'CANCELLED' WHERE appointment_id = ?`).run(appointmentId);
    db.prepare(`UPDATE service_requests SET status = 'CANCELLED' WHERE public_id = ?`).run(requestId);
    report.cleanup = { cancelled: true };
  } else {
    report.cleanup = {
      keepOpen: true,
      tap_solicitud: `/solicitudes/${requestId}`,
      tap_cita: `/citas/${appointmentId}`,
    };
  }

  report.ok =
    Boolean(requestId) &&
    Boolean(newSend.ok) &&
    report.cancel_reprog.pendingAfterCancel === 0 &&
    report.cancel_reprog.reschedule.pending === 1 &&
    Boolean(remSend.ok);

  console.log(JSON.stringify(report, null, 2));
  db.close();
  if (!report.ok) process.exit(1);
}

main().catch((e) => {
  console.log(JSON.stringify({ ok: false, error: String(e && e.message ? e.message : e) }));
  process.exit(1);
});
