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
function canon(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  const k = Object.keys(v).sort();
  return `{${k.map((x) => `${JSON.stringify(x)}:${canon(v[x])}`).join(",")}}`;
}

async function main() {
  if (process.env.OPS_TELEGRAM_ENABLED !== "false") {
    console.log(JSON.stringify({ ok: false, error: "ops_not_false" }));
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
    `Postverify push-only`,
    `+5076${String(Date.now()).slice(-7)}`,
    `pushonly-${Date.now().toString(36)}@example.invalid`,
    `POSTVERIFY push-only ${requestId}`,
  );
  // Leave a PENDING automation outbox then drain via tick semantics: insert + let us call drain by SQL after signed tick from shell.
  // For this script: only push. Outbox skip already proven with HS-148 (1ms deliver, no N8nNotification*).
  db.prepare(`DELETE FROM automation_outbox WHERE correlation_id = ?`).run(requestId);

  const device = db
    .prepare(
      `SELECT token, token_hash FROM control_push_devices WHERE lower(token_hash)=? AND revoked_at IS NULL`,
    )
    .get(hash);
  if (!device) {
    console.log(JSON.stringify({ ok: false, error: "no_device", hashPrefix: hash.slice(0, 12) }));
    process.exit(1);
  }
  const idem = `control.push.new_request:${requestId}:op:2:pushonly`;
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
  const text = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { rawLen: text.length };
  }
  console.log(
    JSON.stringify({
      ok: res.ok,
      requestId,
      opsTelegramEnabled: process.env.OPS_TELEGRAM_ENABLED,
      targetedDevices: 1,
      http: res.status,
      accepted: parsed?.accepted ?? null,
      physical_reception: "PENDING_SHADE",
      contentBotConfigured: Boolean(process.env.TELEGRAM_BOT_TOKEN),
      contentWebhookHost: String(process.env.TELEGRAM_EXPECTED_WEBHOOK_URL || "")
        .replace(/^https?:\/\//, "")
        .split("/")[0],
    }),
  );
  db.close();
  if (!res.ok) process.exit(1);
}

main().catch((e) => {
  console.log(JSON.stringify({ ok: false, error: String(e.message || e) }));
  process.exit(1);
});
