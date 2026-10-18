#!/usr/bin/env node
/**
 * Directed unit tests for cancel affirm/deny + slot/reschedule authorization.
 * Loads src/lib/concierge/operation-auth.ts via tsx when available.
 */
import { createHash, randomBytes } from "node:crypto";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const OUT =
  process.env.OUT_DIR ||
  `docs/auditoria-homestead-app/evidence/concierge-auth-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`;
mkdirSync(OUT, { recursive: true });

const failures = [];
const assertions = [];

function assert(cond, msg) {
  assertions.push({ ok: Boolean(cond), msg });
  if (!cond) failures.push(msg);
}

async function loadAuth() {
  const probe = spawnSync(
    "npx",
    [
      "--yes",
      "tsx",
      "-e",
      "import('./src/lib/concierge/operation-auth.ts').then(m=>console.log(Object.keys(m).join(',')))",
    ],
    { cwd: process.cwd(), encoding: "utf8", timeout: 60000, shell: true },
  );
  if (probe.status !== 0 || !String(probe.stdout || "").includes("clientSelectedOfferedSlot")) {
    throw new Error(`tsx load failed: ${probe.stderr || probe.stdout || probe.status}`);
  }
  // Prefer spawning assertions via tsx runner for reliable TS import on Windows.
  return null;
}

function slotState(overrides = {}) {
  return {
    awaitingSlotSelection: true,
    lastAvailabilityAt: new Date().toISOString(),
    offeredSlots: [
      { date: "2026-10-20", time: "10:00", label: "10:00 a. m." },
      { date: "2026-10-20", time: "14:00", label: "2:00 p. m." },
    ],
    facts: {},
    ...overrides,
  };
}

async function main() {
  const auth = await loadAuth();

  // Affirm / deny matrix
  assert(auth.clientAffirmsCancellation("sí") === true, "sí affirms");
  assert(auth.clientDeniesCancellation("no") === true, "no denies");
  assert(auth.clientDeniesCancellation("no confirmo") === true, "no confirmo denies");
  assert(auth.clientDeniesCancellation("todavía no") === true, "todavía no denies");
  assert(auth.clientDeniesCancellation("sí, pero no canceles") === true, "sí pero no canceles denies");
  assert(auth.clientAffirmsCancellation("sí, pero no canceles") === false, "sí pero no canceles not affirm");
  assert(auth.clientAffirmsCancellation("confirmo") === false, "bare confirmo ambiguous");
  assert(auth.clientAffirmsCancellation("confirmo la cancelación") === true, "explicit cancel affirm");

  // Second-service affirm (not only one phrase)
  assert(auth.clientAffirmsSecondService("por separado, registra electricidad") === true, "por separado affirms");
  assert(auth.clientAffirmsSecondService("abre otra solicitud de electricidad") === true, "otra solicitud affirms");
  assert(auth.clientAffirmsSecondService("también hay un tomacorriente") === false, "mention alone not affirm");

  // Clock parsing
  assert(auth.parseSpokenClock24("Me sirve 2:00 p. m.") === "14:00", "2pm → 14:00");
  assert(auth.parseSpokenClock24("2:00 a. m.") === "00:00", "2am → 00:00");
  assert(auth.parseSpokenClock24("a las 10 de la mañana") === "10:00", "10 mañana");

  const offered = slotState();

  // Me sirve 2:00 p. m. → book 14:00
  assert(
    auth.clientSelectedOfferedSlot(offered, "2026-10-20", "14:00", "Me sirve 2:00 p. m.").ok === true,
    "me sirve 2pm selects 14:00",
  );

  // No me sirve 2:00 p. m. → reject
  assert(
    auth.clientSelectedOfferedSlot(offered, "2026-10-20", "14:00", "No me sirve 2:00 p. m.").ok === false,
    "no me sirve rejects",
  );

  // 2:00 a. m. must never authorize 14:00
  assert(
    auth.clientSelectedOfferedSlot(offered, "2026-10-20", "14:00", "Me sirve 2:00 a. m.").code === "clock_mismatch",
    "2am ≠ 14:00",
  );

  // Inquiry → consult, not book
  assert(
    auth.clientSelectedOfferedSlot(offered, "2026-10-20", "14:00", "¿Tienen a las 2?").code ===
      "inquiry_not_selection",
    "tienen a las 2 is inquiry",
  );

  // Model args alone (empty client evidence) → reject
  assert(
    auth.clientSelectedOfferedSlot(offered, "2026-10-20", "14:00", "hola").ok === false,
    "model args alone no selection",
  );

  // Wrong offered slot vs client clock
  assert(
    auth.clientSelectedOfferedSlot(offered, "2026-10-20", "10:00", "Me sirve 2:00 p. m.").code ===
      "clock_mismatch",
    "client 14:00 ≠ model 10:00",
  );

  // Expired offer
  const expiredOffer = slotState({
    lastAvailabilityAt: new Date(Date.now() - 40 * 60 * 1000).toISOString(),
  });
  assert(
    auth.clientSelectedOfferedSlot(
      expiredOffer,
      "2026-10-20",
      "14:00",
      "Me sirve 2:00 p. m.",
      new Date(),
    ).code === "offer_expired",
    "expired offer rejected",
  );

  // Reschedule: unsure when
  assert(
    auth.clientNamedRescheduleTarget(
      "Quiero reprogramar, pero todavía no sé cuándo",
      "2026-10-21",
      "10:00",
    ).code === "no_target_time",
    "reschedule without when blocked",
  );

  // Reschedule: named clock matches
  assert(
    auth.clientNamedRescheduleTarget(
      "reprograma para mañana a las 10:00 a. m.",
      "2026-10-21",
      "10:00",
    ).ok === true,
    "named reschedule 10am ok",
  );

  // Reschedule: model wrong time
  assert(
    auth.clientNamedRescheduleTarget(
      "reprograma para mañana a las 10:00 a. m.",
      "2026-10-21",
      "14:00",
    ).code === "clock_mismatch",
    "reschedule model mismatch blocked",
  );

  // Pending cancel auth
  const prepared = auth.createPendingCancelAuth({
    action: "CANCEL_APPOINTMENT",
    targetId: "HA-1",
    conversationId: "conv-a",
    preparedTurnId: "turn-1",
    stateVersion: 3,
  });
  const state = {
    activeLeadId: "HS-1",
    appointmentId: "HA-1",
    facts: { pendingCancelAuth: auth.serializePendingCancelAuth(prepared.auth) },
  };
  assert(auth.verifyCancelConfirmation({ conversationId: "conv-a", userText: "sí", state }).ok, "sí confirms appt cancel");
  assert(
    !auth.verifyCancelConfirmation({ conversationId: "conv-a", userText: "todavía no", state }).ok,
    "todavía no rejects pending cancel",
  );

  const results = {
    ok: failures.length === 0,
    assertions: assertions.length,
    failures,
    details: assertions,
  };
  writeFileSync(join(OUT, "RESULTS.json"), JSON.stringify(results, null, 2));
  console.log(JSON.stringify({ out: OUT, ok: results.ok, failures, count: assertions.length }, null, 2));
  if (!results.ok) process.exit(1);
}

main().catch((e) => {
  writeFileSync(
    join(OUT, "RESULTS.json"),
    JSON.stringify({ ok: false, error: String(e?.stack || e) }, null, 2),
  );
  console.error(e);
  process.exit(1);
});
