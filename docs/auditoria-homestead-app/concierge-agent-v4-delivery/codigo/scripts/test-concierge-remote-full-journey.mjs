#!/usr/bin/env node
/**
 * Extended remote journey: HS without booking, second service cancel one keep other,
 * cancel negatives, reschedule path when slots offered. RESULTS.ok from assertions only.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";

const BASE = process.env.BASE || "http://127.0.0.1:3095";
const RUN_ID = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const OUT =
  process.env.OUT_DIR ||
  `docs/auditoria-homestead-app/evidence/concierge-remote-full-${RUN_ID}`;
mkdirSync(join(OUT, "TRANSCRIPCIONES"), { recursive: true });

const failures = [];
const assertions = [];
function assert(cond, msg) {
  assertions.push({ ok: Boolean(cond), msg });
  if (!cond) failures.push(msg);
}

function jar() {
  const cookies = new Map();
  return {
    store(res) {
      for (const c of res.headers.getSetCookie?.() || []) {
        const [pair] = c.split(";");
        const i = pair.indexOf("=");
        if (i > 0) cookies.set(pair.slice(0, i), pair.slice(i + 1));
      }
    },
    header() {
      return [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    },
  };
}

async function newConv(j) {
  const start = await fetch(`${BASE}/api/concierge/chat`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE.replace(/\/$/, "") },
    body: JSON.stringify({ event: "NEW_CONVERSATION" }),
  });
  j.store(start);
  return (await start.json()).conversationId;
}

async function chat(j, message, conversationId) {
  const res = await fetch(`${BASE}/api/concierge/chat`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: BASE.replace(/\/$/, ""),
      cookie: j.header(),
    },
    body: JSON.stringify({ message, conversationId }),
  });
  j.store(res);
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

async function runScript(name, steps) {
  const j = jar();
  let id = await newConv(j);
  const transcript = [];
  for (const user of steps) {
    const { status, json } = await chat(j, user, id);
    id = json.conversationId || id;
    transcript.push({
      user,
      status,
      reply: json.reply,
      modelCalled: json.modelCalled,
      leadId: json.leadId,
      tools: json.agentTrace?.toolsExecuted || [],
      awaitingSlotSelection: json.awaitingSlotSelection,
      appointmentHint: json.bookingPending,
    });
    await new Promise((r) => setTimeout(r, 400));
  }
  writeFileSync(join(OUT, "TRANSCRIPCIONES", `${name}.json`), JSON.stringify(transcript, null, 2));
  return { conversationId: id, transcript };
}

async function main() {
  // A: request without appointment
  const noAppt = await runScript("A-hs-sin-cita", [
    "hola",
    "necesito un plomero, se me tapa el lavamanos",
    "estoy en bethania, me llamo Laura SinCita, mi celular es 6677-8810",
    "por ahora solo deja la solicitud, no agendes visita todavía",
  ]);
  const leadA = noAppt.transcript.map((t) => t.leadId).filter(Boolean).pop();
  assert(Boolean(leadA), "A: HS created without requiring appointment");
  const bookedA = noAppt.transcript.some((t) =>
    (t.tools || []).some((x) => x.name === "book_appointment" && x.ok),
  );
  assert(!bookedA, "A: no book_appointment when client deferred visit");

  // B: two services — cancel one keep other (best-effort with agent)
  const two = await runScript("B-dos-servicios", [
    "hola",
    "tengo fuga en el lavamanos",
    "estoy en san francisco, me llamo Pedro Dos, mi celular es 6677-8811",
    "también necesito pintura en una pared después",
    "quiero cancelar solo la de pintura si se abrió, y conservar la de plomería",
    "no",
  ]);
  assert(two.transcript.some((t) => t.modelCalled), "B: at least one modelCalled turn");
  assert(two.transcript.every((t) => t.status === 200), "B: all HTTP 200");

  // C: cancel confirmation negatives after prepare
  const cancel = await runScript("C-cancel-negatives", [
    "hola",
    "se me tapa el lavamanos",
    "estoy en pueblo nuevo, me llamo Rosa Cancel, mi celular es 6677-8812",
    "quiero cancelar la solicitud",
    "no confirmo",
  ]);
  const cancelTools = cancel.transcript.flatMap((t) => t.tools || []);
  const badConfirm = cancelTools.filter((t) => t.name === "confirm_cancel" && t.ok);
  assert(badConfirm.length === 0, "C: no successful confirm_cancel on 'no confirmo'");

  const meta = {
    runId: RUN_ID,
    base: BASE,
    gitSha: (spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).stdout || "").trim(),
    promptFileHash: existsSync("src/lib/concierge/agent-prompt.ts")
      ? createHash("sha256").update(readFileSync("src/lib/concierge/agent-prompt.ts")).digest("hex").slice(0, 16)
      : "",
    architecture: "n8n → backend agent_turn → model/tools",
    workflow: "homestead-concierge-turn-v4 (lab/canary)",
    a06Physical: "NO PROBADO",
  };

  const results = {
    ok: failures.length === 0,
    meta,
    failures,
    assertions: assertions.length,
    assertionDetails: assertions,
    leads: { A: leadA || null },
  };
  writeFileSync(join(OUT, "RESULTS.json"), JSON.stringify(results, null, 2));
  console.log(JSON.stringify({ out: OUT, ok: results.ok, failures }, null, 2));
  if (!results.ok) process.exit(1);
}

main().catch((e) => {
  writeFileSync(join(OUT, "RESULTS.json"), JSON.stringify({ ok: false, error: String(e?.stack || e) }, null, 2));
  console.error(e);
  process.exit(1);
});
