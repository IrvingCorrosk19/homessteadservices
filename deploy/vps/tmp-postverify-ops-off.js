const crypto = require("crypto");
const Database = require("better-sqlite3");
const fs = require("fs");

const db = new Database("/app/data/homestead.sqlite");
const hash = fs.readFileSync("/tmp/device-hash.txt", "utf8").trim().toLowerCase();
const secret = process.env.N8N_HOMESTEAD_WEBHOOK_SECRET;
const pushUrl = process.env.N8N_CONTROL_PUSH_WEBHOOK_URL;

function nowIso() {
  return new Date().toISOString();
}
function uuid() {
  return crypto.randomUUID();
}
function canon(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  const k = Object.keys(v).sort();
  return `{${k.map((x) => `${JSON.stringify(x)}:${canon(v[x])}`).join(",")}}`;
}

async function signedPost(url, payload) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Homestead-Timestamp": timestamp,
      "X-Homestead-Webhook-Secret": secret,
    },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { rawLen: text.length };
  }
  return { ok: res.ok, status: res.status, json };
}

async function main() {
  const report = {
    opsTelegramEnabled: process.env.OPS_TELEGRAM_ENABLED,
    controlPushEnabled: process.env.CONTROL_PUSH_ENABLED,
    telegramBotSet: Boolean(process.env.TELEGRAM_BOT_TOKEN),
    contentWebhookSet: Boolean(process.env.TELEGRAM_EXPECTED_WEBHOOK_URL),
  };
  if (report.opsTelegramEnabled !== "false") {
    console.log(JSON.stringify({ ok: false, error: "ops_not_false", report }));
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
  const eventId = uuid();

  db.prepare(
    `INSERT INTO service_requests (
      public_id, created_at, updated_at, status, name, phone, email, property, service,
      message, photos_json, facts_json, campaign_public_id, piece_public_id, utm_json, hs_ref, is_test
    ) VALUES (?, ?, ?, 'NEW', ?, ?, ?, 'house', 'plumbing', ?, '[]', '', '', '', '', '', 0)`,
  ).run(
    requestId,
    createdAt,
    createdAt,
    `Postverify ops-off`,
    `+5076${String(Date.now()).slice(-7)}`,
    `postverify-${Date.now().toString(36)}@example.invalid`,
    `POSTVERIFY OPS off ${requestId}. No customer.`,
  );

  const data = {
    event: "service_request.created",
    requestId,
    createdAt,
    customer: { name: "Postverify", phone: "+50760000000", email: "x@example.invalid" },
    service: { slug: "plumbing", type: "plumbing", property: "house", description: "postverify" },
  };
  db.prepare(
    `INSERT INTO automation_outbox (
      event_id, event_type, correlation_id, idempotency_key, payload_json,
      status, attempts, max_attempts, next_attempt_at, created_at, updated_at
    ) VALUES (?, 'service_request.created', ?, ?, ?, 'PENDING', 0, 8, ?, ?, ?)`,
  ).run(
    eventId,
    requestId,
    `service_request.created:${requestId}`,
    JSON.stringify({
      eventId,
      eventType: "service_request.created",
      correlationId: requestId,
      idempotencyKey: `service_request.created:${requestId}`,
      occurredAt: createdAt,
      data,
    }),
    createdAt,
    createdAt,
    createdAt,
  );

  const tick = await signedPost("http://127.0.0.1:3000/api/internal/content/scheduler-tick", {});
  await new Promise((r) => setTimeout(r, 1500));
  const outbox = db
    .prepare(`SELECT status, last_error, attempts, delivered_at FROM automation_outbox WHERE event_id = ?`)
    .get(eventId);
  const telegramNotified = db
    .prepare(`SELECT telegram_notified_at FROM service_requests WHERE public_id = ?`)
    .get(requestId);

  report.requestId = requestId;
  report.eventId = eventId;
  report.tick = { status: tick.status, ok: tick.ok };
  report.outbox = outbox;
  report.telegramNotifiedAt = telegramNotified?.telegram_notified_at || null;
  // With gate: DELIVERED, no telegram_notified stamp, no n8n network needed
  report.opsTelegramSuppressed =
    outbox?.status === "DELIVERED" && !telegramNotified?.telegram_notified_at;

  const device = db
    .prepare(
      `SELECT token, token_hash FROM control_push_devices
       WHERE lower(token_hash)=? AND revoked_at IS NULL`,
    )
    .get(hash);
  if (!device) {
    report.push = { ok: false, error: "no_device" };
  } else {
    const idem = `control.push.new_request:${requestId}:op:2:postverify`;
    const pushPayload = {
      event: "control.push.send",
      eventType: "control.push.new_request",
      idempotencyKey: idem,
      correlationId: requestId,
      subjectId: "op:2",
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
      fcmTokens: [device.token],
      tokens: [{ tokenHash: String(device.token_hash).slice(0, 12) }],
    };
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = crypto.createHmac("sha256", secret).update(`${ts}.${canon(pushPayload)}`).digest("hex");
    const res = await fetch(pushUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Homestead-Timestamp": ts,
        "X-Homestead-Signature": `sha256=${sig}`,
        "X-Homestead-Webhook-Secret": secret,
        "X-Homestead-Idempotency-Key": idem,
      },
      body: JSON.stringify(pushPayload),
    });
    const bodyText = await res.text();
    let parsed = null;
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      parsed = { rawLen: bodyText.length };
    }
    report.push = {
      http: res.status,
      ok: res.ok,
      accepted: parsed?.accepted ?? null,
      targetedDevices: 1,
      physical_reception: "PENDING_SHADE",
    };
  }

  report.ok =
    report.opsTelegramSuppressed &&
    report.contentWebhookSet &&
    report.telegramBotSet &&
    Boolean(report.push?.ok);

  console.log(JSON.stringify(report, null, 2));
  db.close();
  if (!report.ok) process.exit(1);
}

main().catch((e) => {
  console.log(JSON.stringify({ ok: false, error: String(e && e.message ? e.message : e) }));
  process.exit(1);
});
