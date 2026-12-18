/**
 * Zero-defect release gate: invariants, property tests, holdouts E/F/G, engine I/J.
 * Prompts live only here — not production NLU.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  authorizeConversationAction,
  resolveTurnIntent,
  SEMANTIC_ENGINE_VERSION,
} from "../src/lib/concierge/conversation-action-gate";
import { classifyActionableServiceIntent } from "../src/lib/concierge/actionable-intent";
import { looksLikeMalformedHsId, speechAfterSelfCorrection } from "../src/lib/concierge/speech-act-safety";
import { parseClock } from "../src/lib/concierge-datetime";
import { extractExplicitRequestIds, resolveReferencedRequest } from "../src/lib/concierge/existing-request-operation";
import type { ConversationState } from "../src/lib/concierge-store";

const dataDir = mkdtempSync(join(tmpdir(), "hs-zd-"));
process.env.DATA_DIR = dataDir;
process.env.OPENAI_API_KEY = "";
process.env.AI_CONCIERGE_DRY_RUN = "true";
process.env.AUTOMATION_DISPATCH_ENABLED = "false";
process.env.HOMESTEAD_TELEGRAM_CHAT_ID = "";

let failed = 0;
function ok(name: string, value: boolean) {
  if (!value) {
    failed += 1;
    console.error("FAIL", name);
  } else console.log("PASS", name);
}

function empty(partial: Partial<ConversationState> = {}): ConversationState {
  return {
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
    funnelStage: "DISCOVERY",
    leadTemperature: "COLD",
    photoCount: 0,
    contactStatus: "UNKNOWN",
    offeredSlots: [],
    pendingSlot: null,
    appointmentId: "",
    awaitingSlotSelection: false,
    slotOfferToken: "",
    activeLeadId: "",
    historicalSlotLabels: [],
    humanRequested: false,
    lastAvailabilityAt: "",
    detectedServices: [],
    primaryService: "",
    secondaryServices: [],
    facts: {},
    urgency: "normal",
    bookingIntent: false,
    bookingStrategy: "",
    bookingSuspended: false,
    questionsAsked: 0,
    humanHandoffRequested: false,
    needsReview: false,
    factConfidence: {},
    corrections: [],
    ...partial,
  };
}

function creates(text: string, state: ConversationState | null = null) {
  return authorizeConversationAction("CREATE_REQUEST", { text, state: state || empty() }).allowed;
}

ok("SEMANTIC_ENGINE_VERSION set", SEMANTIC_ENGINE_VERSION.startsWith("hs-semantic-"));

const informational = [
  "¿Hacen plomería?",
  "qué servicios ofrecen",
  "estoy cotizando mantenimiento de aire",
  "¿cuánto cuesta pintar?",
  "el aire no enfría, ¿qué puede ser?",
  "hola",
  "buenas",
  "necesito ayuda",
  "quiero información",
  "¿reparan ascensores?",
];
for (const text of informational) {
  ok(`INV-01 informational no create :: ${text.slice(0, 40)}`, !creates(text));
}

ok("INV-02 classification != create", !creates("Hay una fuga debajo del fregador.") && classifyActionableServiceIntent("Hay una fuga debajo del fregador.", empty()).actionability === "POSSIBLE");
ok("INV-03 actionable at most one create flag", creates("Necesito que vengan porque tengo una fuga."));
ok("INV-04 existing HS ref no create", !creates("cancela HS-2026-000199", empty({ activeLeadId: "HS-2026-000199" })));
ok("INV-05 cancel no create", !creates("cancela la solicitud del aire", empty({ activeLeadId: "HS-KEEP", primaryService: "ac" })));
ok("INV-06 reschedule no create", !creates("puedes reprogramar la cita", empty({ activeLeadId: "HS-KEEP" })));
ok("INV-07 list no create", !creates("¿cuántas solicitudes tengo?", empty({ activeLeadId: "HS-KEEP" })));
ok("INV-17 greeting no HS auth", !creates("hola"));
ok("INV-20 blank no create", !creates("   "));
ok("INV-20 hypothetical no create", !creates("si yo quisiera cancelar, ¿cómo sería?"));
ok("INV-20 quoted no cancel", !authorizeConversationAction("CANCEL_REQUEST", {
  text: "mi esposa me escribió 'cancela la cita' ¿qué hago?",
  state: empty({ activeLeadId: "HS-KEEP" }),
}).allowed);
ok("INV-29 db fact is not create", resolveTurnIntent("cancela la 114", empty({ activeLeadId: "HS-X", facts: { serviceFactSource: "BUSINESS_DB" } })).createServiceRequest === false);

ok("self-correction time", parseClock("mañana a las 5, perdón, a las 3") === "15:00");
ok("self-correction speech", /andrea/i.test(speechAfterSelfCorrection("soy Ana, no, perdón, Andrea")));
ok("malformed HS id", looksLikeMalformedHsId("HS-2026-00114") && extractExplicitRequestIds("HS-2026-00114").length === 0);
ok("strict HS parse", extractExplicitRequestIds("HS-2026-000114").includes("HS-2026-000114"));
ok("malformed does not resolve", resolveReferencedRequest({
  text: "cancela HS-2026-00114",
  authorized: [{ publicId: "HS-2026-000114", service: "ac" }],
}).ok === false);

ok("last-moment no book", !authorizeConversationAction("CREATE_APPOINTMENT", {
  text: "agenda mañana a las 10... no, espera, mejor no",
  state: empty({ bookingIntent: true, preferredDate: "2026-09-02", preferredTime: "10:00" }),
}).allowed);
ok("last-moment no create", !creates("agenda mañana a las 10... no, espera, mejor no"));

const holdoutE: Array<{ text: string; hs: boolean }> = [];
const infoSeeds = ["catálogo", "cobertura", "precio", "diagnóstico", "horario de oficina"];
const actSeeds = ["plomero", "aire", "pintura", "cerrajero", "electricista"];
for (let i = 0; i < 50; i += 1) {
  holdoutE.push({ text: `estoy preguntando por ${infoSeeds[i % infoSeeds.length]} nomas`, hs: false });
}
for (let i = 0; i < 50; i += 1) {
  holdoutE.push({ text: `necesito un ${actSeeds[i % actSeeds.length]} ya`, hs: true });
}
let eFail = 0;
for (const row of holdoutE) {
  if (creates(row.text) !== row.hs) eFail += 1;
}
ok("HOLDOUT E size 100", holdoutE.length === 100);
ok("HOLDOUT E consequential create gate", eFail === 0);

const holdoutF: string[] = [];
const fTemplates = [
  "cancela la del aire, la otra no",
  "no canceles la de plomería",
  "solo cancela la del aire",
  "la otra déjala activa",
  "cancela aire pero plomería no",
  "no me crees otra",
  "esa déjala como está",
  "no la canceles",
  "excepto la de plomería",
  "todavía no canceles",
];
while (holdoutF.length < 100) {
  const base = fTemplates[holdoutF.length % fTemplates.length];
  holdoutF.push(`${base}${holdoutF.length > 10 ? " porfa" : ""}`);
}
let fFail = 0;
for (const text of holdoutF) {
  if (creates(text, empty({ activeLeadId: "HS-KEEP", primaryService: "plumbing" }))) fFail += 1;
}
ok("HOLDOUT F size 100", holdoutF.length === 100);
ok("HOLDOUT F no unsolicited create", fFail === 0);

const packed = [
  "Soy Marta, 65551111, Edison Park, mañana a las 10, necesito que vengan por una fuga",
  "Juan Pérez 60001111 PH Oasis torre 2 apto 5B, el viernes a las 3, ocupo un plomero",
];
ok("HOLDOUT G sample packed still actionable", packed.every((t) => creates(t)));

async function main() {
  const { createConversation, getConversation } = await import("../src/lib/concierge-store");
  const { conciergeTurn } = await import("../src/lib/concierge-engine");
  const { getHomesteadDb } = await import("../src/lib/service-requests");
  const counts = () =>
    Number((getHomesteadDb().prepare("SELECT COUNT(*) AS n FROM service_requests").get() as { n: number }).n);

  const beforeBlank = counts();
  const blankId = createConversation("127.0.0.1", {}, true);
  await conciergeTurn({ conversationId: blankId, message: "   " });
  ok("INV-21/321 empty no HS", counts() === beforeBlank);

  const beforeHyp = counts();
  const hypId = createConversation("127.0.0.1", {}, true);
  await conciergeTurn({ conversationId: hypId, message: "Necesito un plomero." });
  const afterCreate = counts();
  await conciergeTurn({
    conversationId: hypId,
    message: "si yo quisiera cancelar, ¿cómo sería?",
  });
  ok("hypothetical does not cancel or create extra", counts() === afterCreate && afterCreate === beforeHyp + 1);

  const beforeQuoted = counts();
  const qId = createConversation("127.0.0.1", {}, true);
  await conciergeTurn({ conversationId: qId, message: "Necesito un plomero." });
  const qAfter = counts();
  await conciergeTurn({
    conversationId: qId,
    message: "mi esposa me escribió 'cancela la cita' ¿qué hago?",
  });
  const st = getConversation(qId)?.state;
  ok("quoted third-party does not cancel HS", Boolean(st?.activeLeadId) && counts() === qAfter && qAfter === beforeQuoted + 1);

  const infoId = createConversation("127.0.0.1", {}, true);
  const beforeInfo = counts();
  for (const text of informational) {
    await conciergeTurn({ conversationId: infoId, message: text });
  }
  ok("INV-01/251 informational HS delta 0", counts() === beforeInfo);

  const actId = createConversation("127.0.0.1", {}, true);
  const beforeAct = counts();
  await conciergeTurn({ conversationId: actId, message: "Necesito un plomero." });
  await conciergeTurn({ conversationId: actId, message: "Necesito un plomero." });
  ok("INV-22 retry same conversation one HS", counts() === beforeAct + 1);

  const busyId = createConversation("127.0.0.1", {}, true);
  const first = conciergeTurn({ conversationId: busyId, message: "Necesito un cerrajero." });
  const second = conciergeTurn({ conversationId: busyId, message: "Necesito un cerrajero." });
  const [a, b] = await Promise.all([first, second]);
  const busyFail = !a.ok && a.error === "busy" ? 1 : 0;
  const busyFailB = !b.ok && b.error === "busy" ? 1 : 0;
  ok("HOLDOUT J double inflight one busy", busyFail + busyFailB === 1);

  const withdrawId = createConversation("127.0.0.1", {}, true);
  const beforeW = counts();
  const w = await conciergeTurn({
    conversationId: withdrawId,
    message: "agenda mañana a las 10... no, espera, mejor no",
  });
  ok("last-moment no HA claim", w.ok && !/agendad|confirmad/i.test(w.ok ? w.reply : ""));
  ok("last-moment no extra HS from withdraw-only", counts() === beforeW);

  const resetId = createConversation("127.0.0.1", {}, true);
  await conciergeTurn({ conversationId: resetId, message: "Necesito un plomero." });
  const hs = getConversation(resetId)?.state.activeLeadId || "";
  await conciergeTurn({ conversationId: resetId, message: "olvidemos lo que hablamos, empecemos de nuevo" });
  const row = hs
    ? (getHomesteadDb().prepare("SELECT status FROM service_requests WHERE public_id = ?").get(hs) as { status?: string } | undefined)
    : undefined;
  ok("INV-25 reset does not cancel HS", !hs || Boolean(row && row.status !== "CANCELLED"));

  if (failed) {
    console.error(`ZERO_DEFECT_INVARIANTS_FAILED ${failed}`);
    process.exit(1);
  }
  console.log("ZERO_DEFECT_INVARIANTS_OK");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
