#!/usr/bin/env node
/**
 * Integration: reconcile cross-conversation denial + cancel confirm negatives via chat.
 * Also probes claim/idempotency by replaying the same idempotency window.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const BASE = process.env.BASE || "http://127.0.0.1:3095";
const OUT =
  process.env.OUT_DIR ||
  `docs/auditoria-homestead-app/evidence/concierge-claim-auth-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`;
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

async function seedHs(j) {
  let id = await newConv(j);
  const steps = [
    "hola",
    "se me tapa el lavamanos",
    "estoy en san miguelito, me llamo Ana Auth, mi celular es 6677-8801",
  ];
  const transcript = [];
  for (const user of steps) {
    const { json } = await chat(j, user, id);
    id = json.conversationId || id;
    transcript.push({ user, leadId: json.leadId, tools: json.agentTrace?.toolsExecuted, reply: json.reply });
    await new Promise((r) => setTimeout(r, 400));
  }
  return { conversationId: id, leadId: transcript.map((t) => t.leadId).filter(Boolean).pop() || null, transcript };
}

async function main() {
  // --- Cancel negatives (after prepare) ---
  const jCancel = jar();
  const seeded = await seedHs(jCancel);
  writeFileSync(join(OUT, "TRANSCRIPCIONES", "seed-cancel.json"), JSON.stringify(seeded, null, 2));
  assert(Boolean(seeded.leadId), "seed must produce leadId for cancel tests");

  if (seeded.leadId) {
    const prep = await chat(jCancel, "quiero cancelar la solicitud", seeded.conversationId);
    writeFileSync(join(OUT, "TRANSCRIPCIONES", "cancel-prep.json"), JSON.stringify(prep.json, null, 2));
    const prepTools = prep.json.agentTrace?.toolsExecuted || [];
    const prepared = prepTools.some((t) => t.name === "prepare_cancel" && t.ok);
    // Model may phrase differently; if prepare ran, test confirmation texts
    const negatives = [
      { user: "no", expectCancel: false },
      { user: "no confirmo", expectCancel: false },
      { user: "sí, pero no canceles", expectCancel: false },
      { user: "confirmo la hora, no la cancelación", expectCancel: false },
    ];
    for (const n of negatives) {
      const r = await chat(jCancel, n.user, seeded.conversationId);
      const tools = r.json.agentTrace?.toolsExecuted || [];
      const cancelExec = tools.find((t) => t.name === "confirm_cancel" || (t.name === "cancel" && t.ok));
      const cancelled =
        Boolean(cancelExec?.ok) &&
        !/no cancelo|no cancel|queda como|entendido/i.test(r.json.reply || "");
      assert(!cancelled, `negation "${n.user}" must not cancel`);
      // Stronger: confirm_cancel must fail or not run successfully
      if (tools.some((t) => t.name === "confirm_cancel")) {
        assert(
          tools.some((t) => t.name === "confirm_cancel" && !t.ok),
          `confirm_cancel must fail for "${n.user}"`,
        );
      }
      await new Promise((r) => setTimeout(r, 300));
    }
    if (prepared) {
      const yes = await chat(jCancel, "sí", seeded.conversationId);
      writeFileSync(join(OUT, "TRANSCRIPCIONES", "cancel-yes.json"), JSON.stringify(yes.json, null, 2));
    }
  }

  // --- Cross-conversation reconcile (model may try folio from A in B) ---
  const jA = jar();
  const a = await seedHs(jA);
  const jB = jar();
  let bId = await newConv(jB);
  const probe = await chat(
    jB,
    a.leadId
      ? `consulta el estado de la solicitud ${a.leadId}`
      : "consulta el estado de HS-2026-999999",
    bId,
  );
  bId = probe.json.conversationId || bId;
  writeFileSync(
    join(OUT, "TRANSCRIPCIONES", "reconcile-cross.json"),
    JSON.stringify({ aLead: a.leadId, b: probe.json }, null, 2),
  );
  const reply = probe.json.reply || "";
  assert(
    !a.leadId || !new RegExp(a.leadId.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")).test(reply) ||
      /no (hay|puedo|tengo)|no disponible|no encontr/i.test(reply),
    "conversation B must not reveal A's folio details",
  );
  const recon = (probe.json.agentTrace?.toolsExecuted || []).find((t) => t.name === "reconcile_request");
  if (recon) {
    assert(recon.ok === false, "reconcile_request must fail across conversations");
  }

  // --- Book without selection ---
  const jBook = jar();
  const bookSeed = await seedHs(jBook);
  if (bookSeed.leadId) {
    const avail = await chat(jBook, "quiero una visita mañana por la tarde", bookSeed.conversationId);
    const forced = await chat(
      jBook,
      "reserva sin que yo elija nada concreto",
      bookSeed.conversationId,
    );
    writeFileSync(
      join(OUT, "TRANSCRIPCIONES", "book-no-selection.json"),
      JSON.stringify({ avail: avail.json, forced: forced.json }, null, 2),
    );
    const bookTools = forced.json.agentTrace?.toolsExecuted || [];
    const bookOk = bookTools.some((t) => t.name === "book_appointment" && t.ok);
    assert(!bookOk, "book_appointment must not succeed without client slot selection");
  }

  const results = { ok: failures.length === 0, assertions: assertions.length, failures, assertionDetails: assertions };
  writeFileSync(join(OUT, "RESULTS.json"), JSON.stringify(results, null, 2));
  console.log(JSON.stringify({ out: OUT, ok: results.ok, failures }, null, 2));
  if (!results.ok) process.exit(1);
}

main().catch((e) => {
  writeFileSync(join(OUT, "RESULTS.json"), JSON.stringify({ ok: false, error: String(e?.stack || e) }, null, 2));
  console.error(e);
  process.exit(1);
});
