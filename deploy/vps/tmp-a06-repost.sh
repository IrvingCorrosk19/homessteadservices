#!/bin/sh
set -eu
# Re-send control push for existing fixture (physical shade retry)
REQ="${1:-HS-2026-000133}"
docker exec homestead_web node - <<'NODE'
const crypto = require("crypto");
const Database = require("better-sqlite3");
const db = new Database("/app/data/homestead.sqlite");
const subjectId = process.env.CONTROL_PUSH_SUBJECT_ID || "op:2";
const secret = process.env.N8N_HOMESTEAD_WEBHOOK_SECRET;
const url = process.env.N8N_CONTROL_PUSH_WEBHOOK_URL;
const requestId = process.env.REQ_ID || "HS-2026-000133";

function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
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
  try { parsed = JSON.parse(text); } catch {}
  return { ok: res.ok, httpStatus: res.status, response: parsed || { rawLen: text.length } };
}

(async () => {
  const devices = db
    .prepare(`SELECT token, token_hash FROM control_push_devices WHERE subject_id = ? AND revoked_at IS NULL`)
    .all(subjectId);
  const stamp = Date.now().toString(36);
  const newIdem = `control.push.new_request:${requestId}:${subjectId}:repost:${stamp}`;
  const payload = {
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
  const send = await postPush(payload);
  console.log(JSON.stringify({ requestId, devices: devices.length, ...send }, null, 2));
  db.close();
  if (!send.ok) process.exit(1);
})().catch((e) => {
  console.log(JSON.stringify({ ok: false, error: String(e && e.message ? e.message : e) }));
  process.exit(1);
});
NODE
