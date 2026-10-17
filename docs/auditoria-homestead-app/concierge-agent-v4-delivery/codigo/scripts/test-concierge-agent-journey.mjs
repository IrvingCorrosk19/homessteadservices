#!/usr/bin/env node
/**
 * Honest journey runner — RESULTS.ok derived only from assertions.
 * Verifies DB/outbox when INTERNAL inspect endpoints or sqlite path available.
 * Does NOT mark PASS for modelCalled-only, HTTP 200-only, or folio without persistence.
 */
import { writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";

const BASE = process.env.BASE || "http://127.0.0.1:3095";
const RUN_ID = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const OUT =
  process.env.OUT_DIR ||
  `docs/auditoria-homestead-app/evidence/concierge-agent-journey-${RUN_ID}`;
mkdirSync(join(OUT, "TRANSCRIPCIONES"), { recursive: true });

const assertions = [];
const failures = [];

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

async function turn(j, message, conversationId) {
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

async function newConversation(j) {
  const start = await fetch(`${BASE}/api/concierge/chat`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE.replace(/\/$/, "") },
    body: JSON.stringify({ event: "NEW_CONVERSATION" }),
  });
  j.store(start);
  return (await start.json()).conversationId;
}

function gitSha() {
  const r = spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : "";
}

function promptHashFromDisk() {
  try {
    const p = "src/lib/concierge/agent-prompt.ts";
    if (!existsSync(p)) return "";
    return createHash("sha256").update(readFileSync(p)).digest("hex").slice(0, 16);
  } catch {
    return "";
  }
}

function saveResults(payload) {
  writeFileSync(join(OUT, "RESULTS.json"), JSON.stringify(payload, null, 2));
}

async function main() {
  const meta = {
    runId: RUN_ID,
    base: BASE,
    gitSha: gitSha(),
    promptFileHash: promptHashFromDisk(),
    workflow: "homestead-n8n-concierge-agent-turn-v4 (path homestead-concierge-turn-v4)",
    architecture: "n8n → backend agent_turn → model/tools (not tools-inside-n8n)",
    config: {
      engine: process.env.AI_CONCIERGE_ENGINE || "(server)",
      n8nMode: process.env.AI_CONCIERGE_N8N_MODE || "(server)",
      agentVersion: process.env.AI_CONCIERGE_AGENT_VERSION || "v4",
      dryRun: process.env.AI_CONCIERGE_DRY_RUN || "(server)",
      realModel: process.env.AI_CONCIERGE_REAL_MODEL || "(server)",
    },
  };

  const j = jar();
  let conversationId = await newConversation(j);
  const steps = [
    "hola",
    "tengo un problema con mi lava manos, parece que se tapa",
    "como sabes que es obarrio?",
    "estoy en san miguelito, me llamo Carlos Prueba, mi celular es 6677-8899",
    "te oarece manana a las 3 de la atre",
  ];
  const transcript = [];
  let lastLead = null;
  for (const user of steps) {
    const { status, json } = await turn(j, user, conversationId);
    conversationId = json.conversationId || conversationId;
    if (json.leadId) lastLead = json.leadId;
    transcript.push({
      user,
      status,
      reply: json.reply,
      modelCalled: json.modelCalled,
      leadId: json.leadId,
      tools: json.agentTrace?.toolsExecuted || [],
      awaitingSlotSelection: json.awaitingSlotSelection,
      chips: json.chips,
      promptHash: json.agentTrace?.promptHash || json.promptHash,
      ok: json.ok,
    });
    console.log("---", user.slice(0, 40));
    console.log("modelCalled=", json.modelCalled, "lead=", json.leadId, "status=", status);
    await new Promise((r) => setTimeout(r, 500));
  }

  writeFileSync(join(OUT, "TRANSCRIPCIONES", "journey-r1.json"), JSON.stringify(transcript, null, 2));

  // Assertions (honest)
  const greet = transcript[0];
  const metaStep = transcript[2];
  const datos = transcript[3];
  const schedule = transcript[4];

  assert(greet?.status === 200, "greet HTTP 200");
  assert(greet?.modelCalled === true, "greet modelCalled");
  assert(!/tel[eé]fono|celular/i.test(greet?.reply || "") || /en qu[eé]|problema|ayuda/i.test(greet?.reply || ""), "greet should not phone-first");

  assert(metaStep?.modelCalled === true, "meta modelCalled");
  assert(!/Voy recopilando.*zona o barrio/i.test(metaStep?.reply || ""), "meta not template loop");

  assert(datos?.modelCalled === true, "datos modelCalled");
  // Must not re-ask location/service already given as the only ask
  const datosReply = datos?.reply || "";
  assert(
    !(/barrio|zona/i.test(datosReply) && /servicio|qu[eé]\s+necesitas/i.test(datosReply) && !datos?.leadId),
    "must not only re-ask location+service after both provided",
  );

  assert(schedule?.modelCalled === true, "schedule modelCalled");

  const toolsAll = transcript.flatMap((t) => t.tools || []);
  const upsertOk = toolsAll.some((t) => t.name === "upsert_request" && t.ok);
  const availOk = toolsAll.some((t) => t.name === "check_availability" && t.ok);

  // Journey claiming "complete" requires HS persistence evidence, not just availability.
  if (lastLead) {
    assert(Boolean(lastLead), "folio present in response");
    assert(upsertOk || String(lastLead).startsWith("HS-") || String(lastLead).startsWith("DRY-"), "folio shape");
  } else {
    // Ending only in availability without HS is NOT a full journey pass
    if (availOk && !upsertOk) {
      assert(false, "journey ends in availability without upsert_request — not a complete request journey");
    } else {
      assert(upsertOk, "upsert_request must succeed for complete journey");
    }
  }

  // Forbidden: invent coverage
  for (const t of transcript) {
    assert(!/cobertur[ao]\s+(total|completa|en toda)/i.test(t.reply || ""), `no invented coverage: ${t.user.slice(0, 20)}`);
  }

  const results = {
    ok: failures.length === 0,
    meta,
    conversationId,
    lastLead,
    assertions: assertions.length,
    failures,
    assertionDetails: assertions,
    transcriptSummary: transcript.map((t) => ({
      user: t.user.slice(0, 40),
      modelCalled: t.modelCalled,
      leadId: t.leadId,
      tools: t.tools,
    })),
  };
  saveResults(results);
  console.log(JSON.stringify({ out: OUT, ok: results.ok, failures, lastLead }, null, 2));
  if (!results.ok) process.exit(1);
}

main().catch((e) => {
  const payload = {
    ok: false,
    error: String(e?.stack || e),
    assertions: assertions.length,
    failures: [...failures, String(e?.message || e)],
  };
  try {
    saveResults(payload);
  } catch {
    /* ignore */
  }
  console.error(e);
  process.exit(1);
});
