#!/usr/bin/env node
/**
 * Simulated Control Push receiver for local certification.
 * Captures payloads, supports forced retries, never talks to FCM.
 */
import { createServer } from "node:http";
import { writeFileSync, mkdirSync, appendFileSync } from "node:fs";
import { join } from "node:path";

const PORT = Number(process.env.SIM_PUSH_PORT || "8791");
const OUT =
  process.env.SIM_PUSH_OUT ||
  `docs/auditoria-homestead-app/evidence/sim-push-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`;
mkdirSync(OUT, { recursive: true });

const received = [];
let failNext = Number(process.env.SIM_PUSH_FAIL_NEXT || "0");

const server = createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, received: received.length }));
    return;
  }
  if (req.method === "GET" && req.url === "/dump") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ received }, null, 2));
    return;
  }
  if (req.method !== "POST") {
    res.writeHead(404);
    res.end("not found");
    return;
  }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8");
  let body = {};
  try {
    body = JSON.parse(raw);
  } catch {
    body = { raw };
  }
  const entry = {
    at: new Date().toISOString(),
    path: req.url,
    headers: {
      idempotency: req.headers["x-homestead-idempotency-key"] || "",
      timestamp: req.headers["x-homestead-timestamp"] || "",
    },
    eventType: body.eventType || body.event || "",
    correlationId: body.correlationId || "",
    idempotencyKey: body.idempotencyKey || "",
    subjectId: body.subjectId || "",
    title: body.android?.notification?.title || body.data?.notification?.title || "",
    body: body.android?.notification?.body || "",
    tokenCount: Array.isArray(body.fcmTokens) ? body.fcmTokens.length : 0,
  };
  received.push(entry);
  appendFileSync(join(OUT, "received.ndjson"), `${JSON.stringify(entry)}\n`);
  writeFileSync(join(OUT, "latest.json"), JSON.stringify(entry, null, 2));
  writeFileSync(join(OUT, "all.json"), JSON.stringify(received, null, 2));

  if (failNext > 0) {
    failNext -= 1;
    res.writeHead(503, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: false, error: "sim_forced_retry" }));
    return;
  }
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ ok: true, accepted: entry.tokenCount || 1, invalidTokenHashes: [] }));
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`SIM_PUSH_RECEIVER http://127.0.0.1:${PORT} out=${OUT}`);
});
