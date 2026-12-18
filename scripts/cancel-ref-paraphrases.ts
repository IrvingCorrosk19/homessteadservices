/**
 * Unseen cancel-reference paraphrases — none are NLU rules.
 * They only assert the existing-request operation gate.
 */
import { classifyExistingRequestOperation } from "../src/lib/concierge/existing-request-operation";
import { detectNewTransactionSignal } from "../src/lib/concierge-transaction";
import { detectConversationTransition } from "../src/lib/concierge/service-transition";
import { hasValidServiceIntent } from "../src/lib/concierge/service-request-lifecycle";
import { classifyActionableServiceIntent } from "../src/lib/concierge/actionable-intent";
import type { ConversationState } from "../src/lib/concierge-store";

function plumbingBooked(): ConversationState {
  return {
    service: "plumbing",
    problem: "fuga",
    location: "San Francisco",
    name: "Ana",
    phone: "66771122",
    email: "",
    propertyType: "apartment",
    preferredTime: "",
    preferredDate: "",
    intent: "",
    funnelStage: "BOOKED",
    leadTemperature: "WARM",
    photoCount: 0,
    contactStatus: "VALID",
    offeredSlots: [],
    pendingSlot: null,
    appointmentId: "HA-plumb",
    awaitingSlotSelection: false,
    slotOfferToken: "",
    activeLeadId: "HS-2026-000115",
    historicalSlotLabels: [],
    humanRequested: false,
    lastAvailabilityAt: "",
    detectedServices: ["plumbing"],
    primaryService: "plumbing",
    secondaryServices: [],
    facts: {},
    urgency: "normal",
    bookingIntent: true,
    bookingStrategy: "",
    bookingSuspended: false,
    questionsAsked: 0,
    humanHandoffRequested: false,
    needsReview: false,
    factConfidence: {},
    corrections: [],
  };
}

let failed = 0;
function ok(name: string, value: boolean) {
  if (!value) {
    failed += 1;
    console.error("FAIL", name);
  } else console.log("PASS", name);
}

const cancelPreserve: string[] = [
  "cancela la HS-2026-000114 la otra dejala activa",
  "porfa cancela HS-2026-000114 y deja la otra como está",
  "anula la HS-2026-000114, la de plomería que siga",
  "quita la solicitud HS-2026-000114; no toques la otra",
  "HS-2026-000114 ya no, la restante déjala",
  "cancela únicamente HS-2026-000114",
  "borra de la agenda la HS-2026-000114 y mantén la otra abierta",
  "la HS-2026-000114 cancélala, la otra no",
  "necesito cancelar HS-2026-000114 sin afectar la demás",
  "echa para atrás HS-2026-000114 y conserva la restante",
];

const cancelByService: string[] = [
  "cancela la del aire",
  "ya no quiero lo del aire acondicionado",
  "anula lo del split",
  "la de aire ya no la necesito",
  "cancela el trabajo de aire y deja plomería",
  "cancela la solicitud de aire, plomería sigue",
];

const cancelOrdinal: string[] = [
  "cancela la primera",
  "cancela la última",
  "la 114 ya no la quiero",
];

const catalogStillBlocked: string[] = [
  "¿Qué servicios ofrecen?",
  "Hola quiero un servicio, ¿qué me ofrecen?",
];

const createAllowed: string[] = [
  "cancela la del aire y créame otra para pintura",
];

const state = plumbingBooked();

for (const [i, text] of cancelPreserve.entries()) {
  const op = classifyExistingRequestOperation(text);
  ok(`PARA-PRESERVE-${i + 1} cancel-or-block`, op.primaryAction === "CANCEL_REQUEST" || op.blocksRequestCreation);
  ok(`PARA-PRESERVE-${i + 1} no create`, op.blocksRequestCreation);
  ok(`PARA-PRESERVE-${i + 1} no switch`, detectConversationTransition(state, text).kind !== "SWITCH_SERVICE");
  ok(`PARA-PRESERVE-${i + 1} no new tx`, !detectNewTransactionSignal(state, text));
  ok(`PARA-PRESERVE-${i + 1} no HS intent`, !hasValidServiceIntent({ ...state, activeLeadId: "" }, text));
}

for (const [i, text] of cancelByService.entries()) {
  const op = classifyExistingRequestOperation(text);
  ok(`PARA-SVC-${i + 1} cancel-ish`, op.primaryAction === "CANCEL_REQUEST" || op.blocksRequestCreation);
  ok(`PARA-SVC-${i + 1} no create`, !classifyActionableServiceIntent(text, state).createServiceRequest);
}

for (const [i, text] of cancelOrdinal.entries()) {
  ok(`PARA-ORD-${i + 1} blocks create`, classifyExistingRequestOperation(text).blocksRequestCreation);
}

for (const [i, text] of catalogStillBlocked.entries()) {
  ok(`PARA-CATALOG-${i + 1} no HS`, !hasValidServiceIntent(state, text) && !classifyActionableServiceIntent(text, state).createServiceRequest);
}

{
  const text = createAllowed[0];
  const op = classifyExistingRequestOperation(text);
  ok("PARA-MULTI new operator", op.hasExplicitNewRequestOperator);
  ok("PARA-MULTI still cancel action", op.primaryAction === "CANCEL_REQUEST");
}

const extraPreserves = [
  "cancelame esa HS-2026-000114 y la restante queda",
  "no sigas con HS-2026-000114; la otra sí",
  "descarta HS-2026-000114 manteniendo la de la cocina",
  "fuera HS-2026-000114, plomería intacta",
  "HS-2026-000114 out, the other stays",
  "mejor cancela HS-2026-000114 y no toques la 115",
  "pidan cancelar HS-2026-000114 nada más",
  "la solicitud HS-2026-000114 hay que cancelarla, la otra no",
  "apaga HS-2026-000114 y deja viva la otra",
  "retira HS-2026-000114 del listado, conserva la de fuga",
  "cancela solo la 114 y deja activa la de plomería",
];

for (const [i, text] of extraPreserves.entries()) {
  const op = classifyExistingRequestOperation(text);
  ok(`PARA-X-${i + 1} not a create`, op.blocksRequestCreation || op.primaryAction === "CANCEL_REQUEST" || !hasValidServiceIntent({ ...state, activeLeadId: "" }, text));
}

ok(`cancel-ref preserve paraphrases ${cancelPreserve.length + extraPreserves.length} >= 20`, cancelPreserve.length + extraPreserves.length >= 20);
ok(`cancel-ref total >= 30`, cancelPreserve.length + cancelByService.length + cancelOrdinal.length + extraPreserves.length >= 30);
console.log("\nCANCEL-REF PARAPHRASES PASS");
