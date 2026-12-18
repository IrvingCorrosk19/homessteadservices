/**
 * God-level hardening: mutation firewall, DB deltas, contrast, negation, greetings.
 * Prompts live only here — not production NLU.
 */
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { authorizeConversationAction, resolveTurnIntent } from "../src/lib/concierge/conversation-action-gate";
import { classifyActionableServiceIntent } from "../src/lib/concierge/actionable-intent";
import { isDeferredCustomerReplyTime, parseNaturalDateTime } from "../src/lib/concierge-datetime";
import { responseReferencesStaleService } from "../src/lib/concierge/service-transition";
import { validateResponseCompatibility } from "../src/lib/concierge/response-compatibility";
import { lockPhotoReplyIncompatibleWithState } from "../src/lib/concierge/turn-context-guards";
import { serviceCatalogCustomerReply } from "../src/lib/concierge/service-playbooks";
import type { ConversationState } from "../src/lib/concierge-store";

const dataDir = mkdtempSync(join(tmpdir(), "hs-god-"));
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

const greetings = [
  "hola",
  "buenas",
  "necesito ayuda",
  "tengo una consulta",
  "quiero información",
  "quiero saber algo",
  "me puedes ayudar?",
];

const contrastPairs: Array<{ a: string; b: string; aHs: boolean; bHs: boolean }> = [
  { a: "¿Hacen plomería?", b: "Necesito plomería.", aHs: false, bHs: true },
  { a: "Mi aire no enfría, ¿qué puede ser?", b: "Mi aire no enfría, necesito que lo revisen.", aHs: false, bHs: true },
  { a: "¿Instalan cerraduras?", b: "Necesito que instalen una cerradura.", aHs: false, bHs: true },
  { a: "¿Hacen pintura?", b: "Quiero que pinten mi apartamento.", aHs: false, bHs: true },
  { a: "Estoy cotizando mantenimiento de aire.", b: "Necesito mantenimiento para el aire.", aHs: false, bHs: true },
  { a: "estoy pensando cambiar la cerradura", b: "Quiero cambiar la cerradura, vengan.", aHs: false, bHs: true },
  { a: "¿Trabajan electricidad?", b: "Necesito un electricista.", aHs: false, bHs: true },
  { a: "el aire está raro", b: "necesito que revisen el aire", aHs: false, bHs: true },
  { a: "hay agua en el piso", b: "necesito que vengan por el agua del piso", aHs: false, bHs: true },
  { a: "¿atienden oficinas?", b: "necesito que vengan a la oficina a revisar una fuga", aHs: false, bHs: true },
  { a: "estoy pensando remodelar la cocina", b: "quiero que pinten la cocina", aHs: false, bHs: true },
  { a: "ustedes ven fugas?", b: "mandenme un plomero", aHs: false, bHs: true },
  { a: "el split hace ruido, es grave?", b: "ocupo un tecnico para el split", aHs: false, bHs: true },
  { a: "qué cubren en el hogar", b: "necesito un pintor", aHs: false, bHs: true },
  { a: "solo preguntaba por plomería", b: "requiero un plomero ya", aHs: false, bHs: true },
  { a: "¿cuánto cuesta pintar un apartamento?", b: "quiero que pinten el apartamento", aHs: false, bHs: true },
  { a: "averiguando de aires", b: "quiero que revisen mi minisplit", aHs: false, bHs: true },
  { a: "se me dañó algo, no se qué", b: "necesito que lo revisen", aHs: false, bHs: true },
  { a: "humedad en una pared", b: "necesito que vengan a ver la humedad", aHs: false, bHs: true },
  { a: "una puerta no cierra bien, qué será", b: "necesito un cerrajero", aHs: false, bHs: true },
  { a: "trabajan feriados?", b: "pueden venir a revisar una fuga", aHs: false, bHs: true },
  { a: "cubren chorrera?", b: "ocupo un plomero en chorrera", aHs: false, bHs: true },
  { a: "me interesa el catálogo", b: "quiero solicitar un cerrajero", aHs: false, bHs: true },
  { a: "el desague va lento", b: "ocupo que reparen el desague", aHs: false, bHs: true },
  { a: "pintan fachadas o no", b: "quiero que pinten la fachada", aHs: false, bHs: true },
];

while (contrastPairs.length < 50) {
  const extra = contrastPairs[contrastPairs.length % 25];
  contrastPairs.push({
    a: `${extra.a} porfa`,
    b: extra.b.replace(/^\w/, (c) => c.toLowerCase()).replace(/^/, "bueno "),
    aHs: extra.aHs,
    bHs: extra.bHs,
  });
}

const negations = [
  "cancela la del aire, la otra no la canceles",
  "esa déjala como está y cancela la del split",
  "no quiero cambiar la de plomería",
  "solo cancela la del aire",
  "la cita sí, la solicitud no",
  "no me crees otra",
  "cancela la del aire y no me crees otra",
  "la otra no",
  "esa no",
  "todavía no canceles nada",
  "no la canceles",
  "no me agendes todavía, solo pregunto horarios",
  "nunca canceles la de plomería",
  "excepto la de plomería, cancela el aire",
  "menos la de plomería",
  "esa sí déjala",
  "ya no quiero lo del aire",
  "no quiero lo del aire, plomería sigue",
  "no todavía, no agendes",
  "no me crees otra solicitud",
  "deja la otra como está",
  "mantén la de la cocina",
  "no toques la otra",
  "la restante no",
  "plomería intacta, cancela aire",
  "no canceles todo",
  "solo el aire fuera",
  "la de fuga no",
  "no cambies la plomería",
  "no la solicitud, solo la cita",
  "cita no, espera la solicitud sí déjala",
  "no me abras otra",
  "sin crear otra, cancela la 114",
  "no sustituyas la de plomería",
  "esa déjala activa",
  "no la otra",
  "cancela únicamente el aire",
  "no agendes si no te pido",
  "no quiero otra de aire",
  "no me hagas un duplicado",
];

const reads = [
  "¿Cuál es la del aire?",
  "¿Qué día está la del aire?",
  "¿Cuál fue mi última solicitud de pintura?",
  "¿cuántas solicitudes tengo?",
  "lista mis solicitudes",
  "dame los números",
];

ok("at least 50 contrast pairs", contrastPairs.length >= 50);
ok("at least 40 negations", negations.length >= 40);

for (const g of greetings) {
  const auth = authorizeConversationAction("CREATE_REQUEST", { text: g, state: empty() });
  ok(`GREET no create auth :: ${g}`, !auth.allowed);
  ok(`GREET classifier :: ${g}`, !classifyActionableServiceIntent(g, empty()).createServiceRequest);
}

for (const pair of contrastPairs) {
  const aCreate = classifyActionableServiceIntent(pair.a, empty()).createServiceRequest;
  const bCreate = classifyActionableServiceIntent(pair.b, empty()).createServiceRequest;
  const aAuth = authorizeConversationAction("CREATE_REQUEST", { text: pair.a, state: empty() }).allowed;
  const bAuth = authorizeConversationAction("CREATE_REQUEST", { text: pair.b, state: empty() }).allowed;
  ok(`CONTRAST a no HS :: ${pair.a.slice(0, 40)}`, aCreate === pair.aHs && aAuth === pair.aHs);
  ok(`CONTRAST b HS :: ${pair.b.slice(0, 40)}`, bCreate === pair.bHs && bAuth === pair.bHs);
}

for (const text of negations) {
  const resolved = resolveTurnIntent(text, empty({ primaryService: "plumbing", activeLeadId: "HS-KEEP" }));
  const create = authorizeConversationAction("CREATE_REQUEST", {
    text,
    state: empty({ primaryService: "plumbing", activeLeadId: "HS-KEEP" }),
    resolved,
  });
  ok(`NEGATION no unsolicited create :: ${text.slice(0, 42)}`, !create.allowed);
}

for (const text of reads) {
  ok(
    `READ not create :: ${text}`,
    !authorizeConversationAction("CREATE_REQUEST", { text, state: empty({ activeLeadId: "HS-KEEP" }) }).allowed,
  );
}

ok("deferred mañana te confirmo", isDeferredCustomerReplyTime("mañana te confirmo") && !parseNaturalDateTime("mañana te confirmo").date);
ok("deferred el viernes te digo", isDeferredCustomerReplyTime("el viernes te digo") && !parseNaturalDateTime("el viernes te digo").date);
ok("not deferred mañana puedo", !isDeferredCustomerReplyTime("mañana puedo") && Boolean(parseNaturalDateTime("mañana puedo").date));
ok("not deferred el viernes puedo", !isDeferredCustomerReplyTime("el viernes puedo"));

ok("apartamento 114 is not create", !classifyActionableServiceIntent("estoy en apartamento 114", empty()).createServiceRequest);
ok("somos 3 is not a clock", parseNaturalDateTime("somos 3 personas").time !== "15:00");

const prod = [
  "src/lib/concierge/service-request-lifecycle.ts",
  "src/lib/concierge-handoff.ts",
  "src/lib/concierge-tools.ts",
  "src/lib/concierge-engine.ts",
  "src/lib/concierge/service-transition.ts",
]
  .map((file) => readFileSync(join(process.cwd(), file), "utf8"))
  .join("\n");
ok("firewall wired in lifecycle", /if \(!input\.authorization\) return null/.test(readFileSync(join(process.cwd(), "src/lib/concierge/service-request-lifecycle.ts"), "utf8")));
ok("firewall wired in handoff", /authorizeConversationAction/.test(readFileSync(join(process.cwd(), "src/lib/concierge-handoff.ts"), "utf8")));
ok("firewall wired in tools", /authorizeConversationAction/.test(readFileSync(join(process.cwd(), "src/lib/concierge-tools.ts"), "utf8")));
ok("firewall wired in engine", /authorizeConversationAction/.test(readFileSync(join(process.cwd(), "src/lib/concierge-engine.ts"), "utf8")));
ok("firewall wired in transition", /authorizeConversationAction/.test(readFileSync(join(process.cwd(), "src/lib/concierge/service-transition.ts"), "utf8")));
ok("no forensic ids in gate", !/HS-2026-00011[4567]/.test(readFileSync(join(process.cwd(), "src/lib/concierge/conversation-action-gate.ts"), "utf8")));
ok("engine uses resolved intent before ensure", /resolveTurnIntent[\s\S]{0,800}ensureActiveServiceRequest/.test(readFileSync(join(process.cwd(), "src/lib/concierge-engine.ts"), "utf8")));
void prod;

async function main() {
  const { createConversation, getConversation } = await import("../src/lib/concierge-store");
  const { conciergeTurn } = await import("../src/lib/concierge-engine");
  const { getHomesteadDb } = await import("../src/lib/service-requests");
  const counts = () =>
    Number((getHomesteadDb().prepare("SELECT COUNT(*) AS n FROM service_requests").get() as { n: number }).n);
  const outbox = () => {
    try {
      return Number((getHomesteadDb().prepare("SELECT COUNT(*) AS n FROM automation_outbox").get() as { n: number }).n);
    } catch {
      return 0;
    }
  };

  async function turn(message: string, id?: string) {
    const conversationId = id || createConversation("127.0.0.1", {}, true);
    const result = await conciergeTurn({ conversationId, message });
    return { result, state: getConversation(conversationId)?.state, id: conversationId };
  }

  const beforeGreet = counts();
  for (const g of greetings) {
    await turn(g);
  }
  ok("GREET HS delta 0", counts() === beforeGreet);

  const beforeInfo = counts();
  const beforeOut = outbox();
  for (let i = 0; i < 10; i += 1) {
    await turn("¿Qué servicios ofrecen?");
    await turn("Estoy viendo qué tipo de trabajos hacen.");
  }
  ok("10 informational HS delta 0", counts() === beforeInfo);
  ok("10 informational outbox not request-created storm", outbox() === beforeOut);

  const vagueId = createConversation("127.0.0.1", {}, true);
  const beforeVague = counts();
  await conciergeTurn({ conversationId: vagueId, message: "El aire no está enfriando." });
  await conciergeTurn({ conversationId: vagueId, message: "Desde ayer." });
  await conciergeTurn({ conversationId: vagueId, message: "¿Qué crees que puede ser?" });
  ok("transition diagnostic no HS", counts() === beforeVague);
  await conciergeTurn({ conversationId: vagueId, message: "Sí, quiero que lo revisen." });
  ok("transition then actionable one HS", counts() === beforeVague + 1);

  const beforeAct = counts();
  await turn("Necesito un plomero.");
  await turn("Necesito que revisen el aire.");
  ok("two explicit actionable +2", counts() === beforeAct + 2);

  const catalogOpenaiShape =
    "Ofrecemos aire acondicionado, plomería, pintura interior y exterior, electricidad, cerrajería y cerraduras digitales, y reparaciones generales.";
  ok("catalog OpenAI shape not stale on empty state", !responseReferencesStaleService(catalogOpenaiShape, empty()));
  ok(
    "catalog OpenAI shape compatible",
    validateResponseCompatibility(catalogOpenaiShape, empty()).compatible,
  );
  ok(
    "catalog OpenAI shape not lock-incompatible",
    !lockPhotoReplyIncompatibleWithState(catalogOpenaiShape, empty()),
  );
  const zombieLock =
    "Perfecto, esta me sirve como parte interior. Solo me falta una foto del canto / pestillo.";
  ok(
    "lock photo still stale after switch to AC",
    responseReferencesStaleService(zombieLock, empty({ primaryService: "ac", service: "ac" })),
  );

  const catalogVariants = [
    "¿Qué servicios ofrecen ustedes?",
    "Hola quiero uns ervicios que me ofreces?",
    "qué hacen ustedes",
    "me puedes decir en qué trabajan",
    "catalogo de servicios porfa",
    "qué tipo de trabajos hacen",
    "ofrecen mantenimiento?",
    "quiero saber qué servicios tienen",
    "en qué se dedican",
    "qué reparaciones cubren",
    "me explican qué atienden",
    "cuáles son sus servicios",
    "hacen de todo o solo algunas cosas",
    "con qué me pueden ayudar",
    "qué cubren en panamá",
    "lista de servicios",
    "a qué se dedican en homestead",
    "ofrecen plomería y aire o qué más",
    "quiero información de los servicios",
    "me cuentas qué tipo de mantenimiento hacen",
    "andan en pintura electricidad y esas cosas?",
    "qué rubros manejan",
  ];
  const catalogMention = /aire|plomer|pintur|electric|cerraj|reparac|remodel/i;
  const beforeCatalogFamily = counts();
  for (const [i, text] of catalogVariants.entries()) {
    const row = await turn(text);
    const intent = classifyActionableServiceIntent(text, empty());
    ok(`CATALOG-VAR ${i + 1} HS+0`, !row.state?.activeLeadId && counts() === beforeCatalogFamily);
    const mustAnswer =
      intent.primaryIntent === "SERVICE_CATALOG_QUESTION" || intent.primaryIntent === "CAPABILITY_QUESTION";
    if (mustAnswer) {
      ok(
        `CATALOG-VAR ${i + 1} answers catalog`,
        Boolean(row.result.ok && catalogMention.test(row.result.ok ? row.result.reply : "")),
      );
    }
  }
  const hours = await turn("¿En qué horario trabajan?");
  ok(
    "hours question still hours",
    Boolean(hours.result.ok && /lunes a s[aá]bado/i.test(hours.result.ok ? hours.result.reply : "")),
  );
  ok("hours question HS+0", !hours.state?.activeLeadId);
  const sundayHours = await turn("¿Trabajan los domingos?");
  ok(
    "plural domingos still hours not catalog dump",
    Boolean(sundayHours.result.ok && /lunes a s[aá]bado/i.test(sundayHours.result.ok ? sundayHours.result.reply : "")),
  );
  ok("catalog family grounded helper", catalogMention.test(serviceCatalogCustomerReply()));

  const a = await turn("Hola quiero uns ervicios que me ofreces?");
  ok("HUMAN-A no HS", !a.state?.activeLeadId);
  ok("HUMAN-A answers catalog", Boolean(a.result.ok && catalogMention.test(a.result.ok ? a.result.reply : "")));
  const sink = await turn("seme danio algo debajo del fregador");
  ok("HUMAN-C no HS", !sink.state?.activeLeadId);

  const packedId = createConversation("127.0.0.1", {}, true);
  await conciergeTurn({ conversationId: packedId, message: "Tengo una fuga y necesito que vengan." });
  await conciergeTurn({ conversationId: packedId, message: "Estoy en Edison Park." });
  const packedTurn = await conciergeTurn({
    conversationId: packedId,
    message:
      "Sí, soy Irving Corro, mi número es 65242345. Si pueden venir mañana como a las 10 de la mañana sería perfecto porque la fuga está empeorando.",
  });
  const packedState = getConversation(packedId)?.state;
  ok("HUMAN-D name", /irving/i.test(packedState?.name || ""));
  ok("HUMAN-D phone", packedState?.contactStatus === "VALID");
  ok("HUMAN-D date", Boolean(packedState?.preferredDate));
  ok("HUMAN-D time", /^\d{2}:\d{2}$/.test(packedState?.preferredTime || ""));
  ok("HUMAN-D no when reask", packedTurn.ok && !/qu[eé]\s+d[ií]a(?:\s+y\s+hora)?/i.test(packedTurn.ok ? packedTurn.reply : ""));

  const readId = createConversation("127.0.0.1", {}, true);
  await conciergeTurn({ conversationId: readId, message: "Necesito un plomero." });
  await conciergeTurn({ conversationId: readId, message: "Soy Carla 65551212 en Betania." });
  const beforeRead = counts();
  await conciergeTurn({ conversationId: readId, message: "¿Cuál es la del aire?" });
  await conciergeTurn({ conversationId: readId, message: "¿cuántas solicitudes tengo?" });
  ok("READ queries HS delta 0", counts() === beforeRead);

  if (failed) {
    console.error(`GOD_LEVEL_HARDENING_FAILED ${failed}`);
    process.exit(1);
  }
  console.log("GOD_LEVEL_HARDENING_OK");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
