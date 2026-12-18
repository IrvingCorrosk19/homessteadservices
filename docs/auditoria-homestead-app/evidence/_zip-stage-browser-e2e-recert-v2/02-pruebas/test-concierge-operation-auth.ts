/**
 * Directed unit tests for cancel affirm/deny + slot/reschedule authorization.
 * Run: npx tsx scripts/test-concierge-operation-auth.ts
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  clientAffirmsCancellation,
  clientAffirmsSecondService,
  clientDeniesCancellation,
  clientNamedRescheduleTarget,
  clientSelectedOfferedSlot,
  createPendingCancelAuth,
  parseSpokenClock24,
  serializePendingCancelAuth,
  verifyCancelConfirmation,
} from "../src/lib/concierge/operation-auth";

const OUT =
  process.env.OUT_DIR ||
  `docs/auditoria-homestead-app/evidence/concierge-auth-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`;
mkdirSync(OUT, { recursive: true });

const failures: string[] = [];
const assertions: Array<{ ok: boolean; msg: string }> = [];

function assert(cond: boolean, msg: string) {
  assertions.push({ ok: Boolean(cond), msg });
  if (!cond) failures.push(msg);
}

function slotState(overrides: Record<string, unknown> = {}) {
  return {
    awaitingSlotSelection: true,
    lastAvailabilityAt: new Date().toISOString(),
    offeredSlots: [
      { date: "2026-10-20", time: "10:00", label: "10:00 a. m." },
      { date: "2026-10-20", time: "14:00", label: "2:00 p. m." },
    ],
    facts: {} as Record<string, string>,
    service: "",
    problem: "",
    location: "",
    name: "",
    phone: "",
    email: "",
    propertyType: "",
    preferredTime: "",
    preferredDate: "",
    intent: "",
    funnelStage: "",
    leadTemperature: "",
    photoCount: 0,
    contactStatus: "VALID" as const,
    pendingSlot: null,
    appointmentId: "",
    slotOfferToken: "",
    activeLeadId: "HS-1",
    historicalSlotLabels: [] as string[],
    humanRequested: false,
    detectedServices: [] as string[],
    primaryService: "plumbing",
    secondaryServices: [] as string[],
    urgency: "",
    bookingIntent: false,
    bookingStrategy: "",
    bookingSuspended: false,
    questionsAsked: 0,
    humanHandoffRequested: false,
    needsReview: false,
    factConfidence: {},
    corrections: [] as string[],
    ...overrides,
  };
}

assert(clientAffirmsCancellation("sí") === true, "sí affirms");
assert(clientDeniesCancellation("no") === true, "no denies");
assert(clientDeniesCancellation("no confirmo") === true, "no confirmo denies");
assert(clientDeniesCancellation("todavía no") === true, "todavía no denies");
assert(clientDeniesCancellation("sí, pero no canceles") === true, "sí pero no canceles denies");
assert(clientAffirmsCancellation("sí, pero no canceles") === false, "sí pero no canceles not affirm");
assert(clientAffirmsCancellation("confirmo") === false, "bare confirmo ambiguous");
assert(clientAffirmsCancellation("confirmo la cancelación") === true, "explicit cancel affirm");

assert(clientAffirmsSecondService("por separado, registra electricidad") === true, "por separado affirms");
assert(clientAffirmsSecondService("abre otra solicitud de electricidad") === true, "otra solicitud affirms");
assert(clientAffirmsSecondService("también hay un tomacorriente") === false, "mention alone not affirm");

assert(parseSpokenClock24("Me sirve 2:00 p. m.") === "14:00", "2pm → 14:00");
assert(parseSpokenClock24("2:00 a. m.") === "02:00", "2am → 02:00");
assert(parseSpokenClock24("12:00 a. m.") === "00:00", "12am → 00:00");
assert(parseSpokenClock24("a las 10 de la mañana") === "10:00", "10 mañana");

const offered = slotState();

assert(
  clientSelectedOfferedSlot(offered, "2026-10-20", "14:00", "Me sirve 2:00 p. m.").ok === true,
  "me sirve 2pm selects 14:00",
);
assert(
  clientSelectedOfferedSlot(offered, "2026-10-20", "14:00", "No me sirve 2:00 p. m.").ok === false,
  "no me sirve rejects",
);
assert(
  clientSelectedOfferedSlot(offered, "2026-10-20", "14:00", "Me sirve 2:00 a. m.").ok === false &&
    (clientSelectedOfferedSlot(offered, "2026-10-20", "14:00", "Me sirve 2:00 a. m.") as { code?: string })
      .code === "clock_mismatch",
  "2am ≠ 14:00",
);
assert(
  (clientSelectedOfferedSlot(offered, "2026-10-20", "14:00", "¿Tienen a las 2?") as { code?: string }).code ===
    "inquiry_not_selection",
  "tienen a las 2 is inquiry",
);
assert(clientSelectedOfferedSlot(offered, "2026-10-20", "14:00", "hola").ok === false, "model args alone no selection");
assert(
  (clientSelectedOfferedSlot(offered, "2026-10-20", "10:00", "Me sirve 2:00 p. m.") as { code?: string }).code ===
    "clock_mismatch",
  "client 14:00 ≠ model 10:00",
);

const expiredOffer = slotState({
  lastAvailabilityAt: new Date(Date.now() - 40 * 60 * 1000).toISOString(),
});
assert(
  (clientSelectedOfferedSlot(
    expiredOffer,
    "2026-10-20",
    "14:00",
    "Me sirve 2:00 p. m.",
    new Date(),
  ) as { code?: string }).code === "offer_expired",
  "expired offer rejected",
);

assert(
  (clientNamedRescheduleTarget(
    "Quiero reprogramar, pero todavía no sé cuándo",
    "2026-10-21",
    "10:00",
  ) as { code?: string }).code === "no_target_time",
  "reschedule without when blocked",
);
assert(
  clientNamedRescheduleTarget("reprograma para mañana a las 10:00 a. m.", "2026-10-21", "10:00").ok === true,
  "named reschedule 10am ok",
);
assert(
  (clientNamedRescheduleTarget(
    "reprograma para mañana a las 10:00 a. m.",
    "2026-10-21",
    "14:00",
  ) as { code?: string }).code === "clock_mismatch",
  "reschedule model mismatch blocked",
);

const prepared = createPendingCancelAuth({
  action: "CANCEL_APPOINTMENT",
  targetId: "HA-1",
  conversationId: "conv-a",
  preparedTurnId: "turn-1",
  stateVersion: 3,
});
const state = slotState({
  appointmentId: "HA-1",
  facts: { pendingCancelAuth: serializePendingCancelAuth(prepared.auth) },
});
assert(verifyCancelConfirmation({ conversationId: "conv-a", userText: "sí", state }).ok, "sí confirms appt cancel");
assert(
  !verifyCancelConfirmation({ conversationId: "conv-a", userText: "todavía no", state }).ok,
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
