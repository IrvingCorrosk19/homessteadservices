/**
 * Blind unseen prompts — not used to author production classifiers.
 * Fail if any of these strings appear in production concierge modules.
 */
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { classifyActionableServiceIntent } from "../src/lib/concierge/actionable-intent";
import { hasValidServiceIntent } from "../src/lib/concierge/service-request-lifecycle";
import { classifyExistingRequestOperation } from "../src/lib/concierge/existing-request-operation";
import type { ConversationState } from "../src/lib/concierge-store";

const dataDir = mkdtempSync(join(tmpdir(), "hs-blind-"));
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

const blindInformational = [
  "andenme el brochure de oficios que manejan",
  "estoy sondeando proveedores de casa, que cubren",
  "me pasas el abanico de especialidades?",
  "trabajo en un local, dan soporte a locales comerciales?",
];

const blindVague = [
  "abajo del lavaplatos se siente raro, no se explicar",
  "el cuarto frio no esta como antes",
  "la pared suda un poco por las mañanas",
];

const blindActionable = [
  "necesito que vengan a revisar una tubería que bota",
  "requiero que revisen el minisplit que no baja temperatura",
  "ocupo que pinten la recamara",
];

const blindCancel = [
  "cancela la del split y no toques la de la cocina",
  "anula lo del minisplit y deja plomeria intacta",
];

const productionFiles = [
  "src/lib/concierge/actionable-intent.ts",
  "src/lib/concierge-engine.ts",
  "src/lib/concierge/packed-extraction.ts",
  "src/lib/concierge/existing-request-operation.ts",
  "src/lib/concierge/service-request-lifecycle.ts",
  "src/lib/concierge/conversation-next-action.ts",
];

const allBlind = [...blindInformational, ...blindVague, ...blindActionable, ...blindCancel];
const prodBlob = productionFiles.map((file) => readFileSync(join(process.cwd(), file), "utf8")).join("\n");

for (const sentence of allBlind) {
  ok(`anti-cheat production lacks :: ${sentence.slice(0, 42)}`, !prodBlob.includes(sentence));
}

for (const text of blindInformational) {
  ok(`BLIND info no HS :: ${text.slice(0, 36)}`, !classifyActionableServiceIntent(text, empty()).createServiceRequest);
  ok(`BLIND info hasValid false :: ${text.slice(0, 28)}`, !hasValidServiceIntent(empty(), text));
}

for (const text of blindVague) {
  ok(`BLIND vague no HS :: ${text.slice(0, 36)}`, !classifyActionableServiceIntent(text, empty()).createServiceRequest);
}

for (const text of blindActionable) {
  ok(`BLIND act HS :: ${text.slice(0, 36)}`, classifyActionableServiceIntent(text, empty()).createServiceRequest);
}

for (const text of blindCancel) {
  const op = classifyExistingRequestOperation(text);
  ok(
    `BLIND cancel blocks create :: ${text.slice(0, 36)}`,
    op.blocksRequestCreation || op.primaryAction === "CANCEL_REQUEST",
  );
}

async function main() {
  const { createConversation, getConversation } = await import("../src/lib/concierge-store");
  const { conciergeTurn } = await import("../src/lib/concierge-engine");
  const { getHomesteadDb } = await import("../src/lib/service-requests");
  const counts = () =>
    Number((getHomesteadDb().prepare("SELECT COUNT(*) AS n FROM service_requests").get() as { n: number }).n);

  for (const text of [...blindInformational, ...blindVague]) {
    const id = createConversation("127.0.0.1", {}, true);
    const before = counts();
    const r = await conciergeTurn({ conversationId: id, message: text });
    ok(`BLIND turn no HS :: ${text.slice(0, 32)}`, counts() === before && !getConversation(id)?.state.activeLeadId);
    ok(`BLIND turn ok :: ${text.slice(0, 24)}`, Boolean(r.ok));
  }

  for (const text of blindActionable) {
    const id = createConversation("127.0.0.1", {}, true);
    const before = counts();
    await conciergeTurn({ conversationId: id, message: text });
    ok(`BLIND turn creates one :: ${text.slice(0, 32)}`, counts() === before + 1);
  }

  if (failed) {
    console.error(`NATURAL_CONVERSATION_BLIND_FAILED ${failed}`);
    process.exit(1);
  }
  console.log("NATURAL_CONVERSATION_BLIND_OK");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
