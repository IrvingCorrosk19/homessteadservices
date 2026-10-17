#!/usr/bin/env node
/**
 * Isolated real-agent smoke: requires Next on BASE with
 * AI_CONCIERGE_ENGINE=n8n AI_CONCIERGE_N8N_MODE=local
 * AI_CONCIERGE_REAL_MODEL=true OPENAI_API_KEY set
 * AI_CONCIERGE_DRY_RUN=true (safe)
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const BASE = process.env.BASE || "http://127.0.0.1:3095";
const OUT = process.env.OUT_DIR || `docs/auditoria-homestead-app/evidence/concierge-agent-v4-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`;

mkdirSync(OUT, { recursive: true });
mkdirSync(join(OUT, "TRANSCRIPCIONES"), { recursive: true });

function jar() {
  const cookies = new Map();
  return {
    store(res) {
      const raw = res.headers.getSetCookie?.() || [];
      for (const c of raw) {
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

async function chat(j, message, conversationId) {
  const body = { message };
  if (conversationId) body.conversationId = conversationId;
  const res = await fetch(`${BASE}/api/concierge/chat`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: BASE.replace(/\/$/, ""),
      cookie: j.header(),
    },
    body: JSON.stringify(body),
  });
  j.store(res);
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function runCase(name, steps) {
  const j = jar();
  const start = await fetch(`${BASE}/api/concierge/chat`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: BASE.replace(/\/$/, ""),
    },
    body: JSON.stringify({ event: "NEW_CONVERSATION" }),
  });
  j.store(start);
  const started = await start.json();
  let conversationId = started.conversationId;
  const transcript = [];
  for (const step of steps) {
    const { status, json } = await chat(j, step.user, conversationId);
    conversationId = json.conversationId || conversationId;
    transcript.push({
      user: step.user,
      status,
      reply: json.reply,
      modelCalled: json.modelCalled,
      leadId: json.leadId,
      agentTrace: json.agentTrace,
      engine: json.engine,
      ok: json.ok,
    });
    if (step.expect) step.expect(json, transcript);
    await new Promise((r) => setTimeout(r, 400));
  }
  writeFileSync(join(OUT, "TRANSCRIPCIONES", `${name}.json`), JSON.stringify(transcript, null, 2));
  return transcript;
}

async function main() {
  const health = await fetch(`${BASE}/api/concierge/chat`).catch(() => null);
  assert(health && health.ok !== undefined, `server not reachable at ${BASE}`);

  const results = { base: BASE, out: OUT, cases: {} };

  // A01 greet — must call model, must NOT ask phone first
  results.cases.A01 = await runCase("A01-hola", [
    {
      user: "hola",
      expect: (j) => {
        assert(j.modelCalled === true, "A01 modelCalled must be true");
        assert(!/tel[eé]fono/i.test(j.reply || ""), `A01 must not ask phone: ${j.reply}`);
        assert(/hola|servicio|ayud/i.test(j.reply || ""), `A01 unexpected: ${j.reply}`);
      },
    },
  ]);

  // A03 problem — understand before contact
  results.cases.A03 = await runCase("A03-lavamanos", [
    {
      user: "tengo un problema con mi lavamanos",
      expect: (j) => {
        assert(j.modelCalled === true, "A03 modelCalled");
        // Should ask clarifying or zone/details — phone ok only after need acknowledged
        assert((j.reply || "").length > 10, "A03 empty reply");
      },
    },
  ]);

  // B01 typo scheduling preference (after seeding facts in one longer path)
  results.cases.B01 = await runCase("B01-manana-atre", [
    {
      user: "hola, se me tapa el lavamanos en San Miguelito, mi teléfono es 6000-1111, me llamo Ana Prueba",
      expect: (j) => assert(j.modelCalled === true, "B01a model"),
    },
    {
      user: "te oarece manana a las 3 de la atre",
      expect: (j) => {
        assert(j.modelCalled === true, "B01b model");
        // Must not repeat bare day/franja without progressing (availability or clarifying preference)
        assert((j.reply || "").length > 15, "B01b empty");
        const t = JSON.stringify(j.agentTrace || {});
        // Prefer check_availability or save_facts in tools
        assert(
          /check_availability|save_facts|upsert/i.test(t) || /horario|disponib|15:00|3/i.test(j.reply || ""),
          `B01b no scheduling progress: ${j.reply} trace=${t}`,
        );
      },
    },
  ]);

  // 141 regression (fictitious)
  results.cases.R141 = await runCase("R141-regression", [
    { user: "hola", expect: (j) => assert(j.modelCalled && !/tel[eé]fono/i.test(j.reply || ""), "r141 greet") },
    {
      user: "tengo un problema con mi lava manos",
      expect: (j) => assert(j.modelCalled === true, "r141 need"),
    },
    {
      user: "como sabes que es obarrio?",
      expect: (j) => {
        assert(j.modelCalled === true, "r141 meta");
        assert(!/^(Voy recopilando).*(zona o barrio)/i.test(j.reply || ""), "r141 ignored meta");
      },
    },
  ]);

  writeFileSync(join(OUT, "RESULTS.json"), JSON.stringify(results, null, 2));
  console.log(JSON.stringify({ ok: true, out: OUT, cases: Object.keys(results.cases) }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
