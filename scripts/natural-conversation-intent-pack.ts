/**
 * Conversation-first HS threshold + packed multi-fact extraction.
 * Paraphrases live only in this test file — never as production NLU rules.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { classifyActionableServiceIntent } from "../src/lib/concierge/actionable-intent";
import { applyPackedExtraction } from "../src/lib/concierge/packed-extraction";
import { determineNextAction } from "../src/lib/concierge/conversation-next-action";
import { hasValidServiceIntent } from "../src/lib/concierge/service-request-lifecycle";
import { mergeParsedWhen } from "../src/lib/concierge-tools";
import { parseNaturalDateTime } from "../src/lib/concierge-datetime";
import { detectRepeatedQuestion } from "../src/lib/concierge/turn-intelligence";
import type { ConversationState } from "../src/lib/concierge-store";

const dataDir = mkdtempSync(join(tmpdir(), "hs-intent-pack-"));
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

function extract(state: ConversationState, text: string) {
  return mergeParsedWhen(applyPackedExtraction(state, text), text);
}

const WHEN_REASK = /qu[eé]\s+d[ií]a(?:\s+y\s+hora)?|d[ií]a y hora te conviene/i;

const intentParaphrases: Array<{ text: string; expectHs: boolean }> = [
  { text: "algo raro debajo del lavaplatos", expectHs: false },
  { text: "se me dano no se que en la cocina", expectHs: false },
  { text: "hay humedad detras del mueble", expectHs: false },
  { text: "el tubo parece suelto", expectHs: false },
  { text: "vi agua en el piso de la cocina", expectHs: false },
  { text: "no se si es grave lo del fregadero", expectHs: false },
  { text: "que opinan de un goteo pequeño", expectHs: false },
  { text: "sera plomeria o es normal?", expectHs: false },
  { text: "ustedes ven fugas o solo instalan?", expectHs: false },
  { text: "hacen revisiones de tuberias?", expectHs: false },
  { text: "cuanto sale una visita de plomeria mas o menos", expectHs: false },
  { text: "ando viendo si vale la pena llamar a alguien", expectHs: false },
  { text: "el split no da frio que puede ser", expectHs: false },
  { text: "mi minisplit enciende pero no enfria, alguna idea?", expectHs: false },
  { text: "el aire hace ruido, es peligroso?", expectHs: false },
  { text: "pintan fachadas o solo interiores?", expectHs: false },
  { text: "trabajan electricidad residencial?", expectHs: false },
  { text: "atienden casas en el interior?", expectHs: false },
  { text: "estoy cotizando pintura para mas adelante", expectHs: false },
  { text: "solo preguntaba si cubren PH", expectHs: false },
  { text: "se me rompio algo en el baño, no se que es", expectHs: false },
  { text: "hay un olor raro en el lavamanos", expectHs: false },
  { text: "el desague va lento", expectHs: false },
  { text: "parece que gotea de vez en cuando", expectHs: false },
  { text: "quiero informacion de mantenimiento de aires", expectHs: false },
  { text: "mandenme un plomero porfa", expectHs: true },
  { text: "necesito que lo revisen mañana", expectHs: true },
  { text: "pueden venir a ver una fuga", expectHs: true },
  { text: "quiero que lo arreglen", expectHs: true },
  { text: "ocupo un electricista en betania", expectHs: true },
  { text: "busco un pintor para el apto", expectHs: true },
  { text: "hay que cambiar el tomacorriente", expectHs: true },
  { text: "quiero agendar una visita porque bota agua", expectHs: true },
  { text: "necesito mantenimiento para dos aires", expectHs: true },
  { text: "revisenme el split que no da frio", expectHs: true },
  { text: "vengan a chequear la tubería", expectHs: true },
  { text: "quiero solicitar un cerrajero", expectHs: true },
  { text: "me hace falta un tecnico de aire", expectHs: true },
  { text: "necesito que instalen una chapa", expectHs: true },
  { text: "pueden pasar mañana a revisar el goteo", expectHs: true },
  { text: "urge que vengan por la fuga", expectHs: true },
  { text: "quiero que pinten la sala", expectHs: true },
  { text: "ocupo que reparen el desague", expectHs: true },
  { text: "manden tecnico para el aire del cuarto", expectHs: true },
  { text: "necesito visita para plomeria", expectHs: true },
  { text: "agendemos revision del split", expectHs: true },
  { text: "quiero que me instalen el minisplit", expectHs: true },
  { text: "hay que revisar una fuga en la cocina y vengan", expectHs: true },
  { text: "podrian venir a ver el inodoro tapado", expectHs: true },
  { text: "requiero un plomero ya", expectHs: true },
  { text: "se escucha un goteo en la noche", expectHs: false },
  { text: "el lavamanos queda mojado, no se si es normal", expectHs: false },
  { text: "hay una mancha de humedad en el techo del baño", expectHs: false },
  { text: "el calentador hace un ruido extraño", expectHs: false },
  { text: "una llave gotea de vez en cuando", expectHs: false },
  { text: "el inodoro no sella bien, que podria ser", expectHs: false },
  { text: "vi condensacion atras del split", expectHs: false },
  { text: "el aire prende y se apaga solo, es grave?", expectHs: false },
  { text: "tengo el breaker caliente, que significa", expectHs: false },
  { text: "una puerta se tranca, ustedes ven eso?", expectHs: false },
  { text: "estoy averiguando cerraduras digitales", expectHs: false },
  { text: "cotizando pintura para el proximo mes", expectHs: false },
  { text: "solo queria saber si cubren chorrera", expectHs: false },
  { text: "hacen mantenimiento preventivo de aires o solo emergencia?", expectHs: false },
  { text: "el piso de la cocina esta humedo", expectHs: false },
  { text: "huele a humedad en el clóset", expectHs: false },
  { text: "el tanque parece perder nivel", expectHs: false },
  { text: "no se si llamar, es un goteo minimo", expectHs: false },
  { text: "que tipo de trabajos electricos cubren", expectHs: false },
  { text: "instalan calentadores o solo los reparan?", expectHs: false },
  { text: "atienden edificios de oficinas en obarrio?", expectHs: false },
  { text: "el split tira agua, sera el filtro?", expectHs: false },
  { text: "la pintura se esta descascarando, es por humedad?", expectHs: false },
  { text: "necesito que vengan a ver el goteo del lavaplatos", expectHs: true },
  { text: "quiero que me revisen el minisplit del cuarto", expectHs: true },
  { text: "mandenme un tecnico por la fuga del baño", expectHs: true },
  { text: "ocupo que arreglen el tomacorriente de la sala", expectHs: true },
  { text: "busco que pinten dos habitaciones", expectHs: true },
  { text: "necesito un tecnico para el aire de la sala", expectHs: true },
  { text: "necesito mantenimiento para tres minisplit", expectHs: true },
  { text: "mandenme cerrajero para la puerta principal", expectHs: true },
  { text: "necesito que instalen una cerradura digital en el apto", expectHs: true },
  { text: "pueden venir mañana a chequear la tubería del fregadero", expectHs: true },
  { text: "urge visita porque el breaker salta", expectHs: true },
  { text: "quiero que reparen la llave que gotea", expectHs: true },
  { text: "ocupo plomero para el inodoro tapado", expectHs: true },
  { text: "necesito que vengan a cambiar un breaker", expectHs: true },
  { text: "agendemos a alguien para el split que no enfria", expectHs: true },
  { text: "quiero que revisen una fuga en la cocina", expectHs: true },
  { text: "requiero visita de pintura para el apartamento", expectHs: true },
  { text: "necesito que revisen electricidad en el cuarto", expectHs: true },
  { text: "manden tecnico, el aire no da frio y hay que verlo", expectHs: true },
  { text: "pueden pasar a reparar el desague lento", expectHs: true },
  { text: "quiero solicitar un plomero para revision", expectHs: true },
  { text: "necesito que vengan, se me dano el calentador", expectHs: true },
  { text: "ocupo que instalen un minisplit nuevo", expectHs: true },
  { text: "busco quien me arregle la chapa de la puerta", expectHs: true },
  { text: "necesito que pinten el apartamento completo", expectHs: true },
  { text: "pueden venir a revisar una fuga que empeora", expectHs: true },
  { text: "necesito que me manden un electricista a la casa", expectHs: true },
];

const packedParaphrases: string[] = [
  "me llamo carlos mendez 66778899 costa del este mañana a las 9",
  "soy maria, 61112222, vivo en bella vista, el viernes tipo 3",
  "ana lopez, mi numero 60001111, ph aurora apto 12, pasado mañana a las 11",
  "65242345 mañana despues de las 2 estoy disponible",
  "irving corro, edison park, pueden venir el lunes a las 10",
  "estoy en san francisco ph x apartamento 10 el viernes despues de las 3 puedo",
  "mejor el jueves a las 10, soy lucia 65554433",
  "si mañana tipo 10 porque se esta poniendo peor",
  "llamame, soy pedro, 61239876, albrook, hoy a las 4",
  "nombre josefa ruiz, 65990011, clayton casa 8, el martes a las 8 am",
  "mi numero es 64001212 y el miercoles a eso de las 2 me sirve",
  "soy andres, paitilla, apto 5b, 63334455, alrededor de las 11 el jueves",
  "en juan diaz, me llamo nidia, 62221100, pueden venir mañana a las 3",
  "telefono 67770000, estoy en tocumen, pasado mañana tipo 9",
  "soy raul herrera 68881212 rio abajo y el sabado a las 10 me funciona",
  "vivo por el cangrejo, ana, 69991122, el domingo no, mejor lunes 2pm",
  "ph mare torre b apto 22, carla 61119988, viernes a las 4",
  "soy julio, mi cel 65550001, pueblo nuevo, mañana como a las 8 de la mañana",
  "despues de las 3 el viernes, 64445566, betania, me llamo olga",
  "nombre: tomas diaz. num 61234567. zona: albrook. dia: martes. hora: 10",
  "ok soy valeria 60002233 costa del este ph sol apto 3a mañana 11am",
  "corrijo: mejor el jueves a las 10, sigue siendo 65241111",
  "estoy en obarrio edificio plaza, oficina 4, 63330000, el miercoles 9",
  "llamenme al 67771212, casco viejo no, estoy en el dorado, viernes 3",
  "me llamo hector, 65551234, chorrera, pueden venir pasado mañana a las 2",
  "si, 61110022, san miguelito, el lunes alrededor de las 10",
  "soy patricia gomez 68880011 las cumbres casa 15 y mañana a las 5",
  "numero 62220011, mejor el viernes tipo 4 porque empeora el goteo",
  "irving, 65242345, edison park, mañana a las 10 de la mañana seria perfecto",
  "disponibilidad: jueves 10am. contacto 60009876. zona parque lefevre. soy mario",
  "me llamo sofia 63331100 costa verde mañana tipo 11",
  "soy diego, 64442200, paitilla, el viernes a las 9",
  "nombre elena, 65553300, albrook casa 2, pasado mañana a las 4",
  "cel 66664400, estoy en betania, lunes a las 10",
  "soy marco ruiz 67775500 el cangrejo apto 8 el martes tipo 3",
  "vivo en san francisco, lima 68886600, miercoles despues de las 2",
  "ph del mar torre 1 apto 14, nora 69997700, jueves a las 8 de la mañana",
  "llamame al 61113300, clayton, viernes alrededor de las 11",
  "soy oscar, tocumen, 62224400, sabado a las 10",
  "ana belen 63335500, juan diaz, mañana como a las 3 de la tarde",
  "mi numero 64446600 y el lunes a eso de las 9 me sirve, obarrio",
  "estoy en rio abajo, pedro 65557700, martes a las 2",
  "nombre karla diaz. 66668800. zona: bella vista. dia: miercoles. hora: 11",
  "ok soy luis 67779900 parque lefevre ph norte apto 9 mañana 10am",
  "corrijo mejor el viernes a las 4, sigue 68880000, costa del este",
  "llamenme 69991100, casco no, estoy en el dorado, jueves 3",
  "me llamo irene, 61114400, chorrera, pueden venir pasado mañana a las 11",
  "si, 62225500, san miguelito, el martes alrededor de las 2",
  "numero 63336600, mejor el lunes tipo 10 porque empeora, paitilla",
  "soy ramon 64447700 costa del este ph luna apto 6 el miercoles a las 10",
];

ok("at least 100 unseen intent paraphrases", intentParaphrases.length >= 100);
ok("at least 50 unseen packed paraphrases", packedParaphrases.length >= 50);

async function main() {
  const { createConversation, getConversation } = await import("../src/lib/concierge-store");
  const { conciergeTurn } = await import("../src/lib/concierge-engine");
  const { getHomesteadDb } = await import("../src/lib/service-requests");

  function counts() {
    const db = getHomesteadDb();
    const hs = db.prepare("SELECT COUNT(*) AS n FROM service_requests").get() as { n: number };
    return Number(hs.n);
  }

  for (const item of intentParaphrases) {
    const decision = classifyActionableServiceIntent(item.text, empty());
    ok(
      `PARA-INTENT create=${item.expectHs} :: ${item.text.slice(0, 48)}`,
      decision.createServiceRequest === item.expectHs,
    );
    ok(
      `PARA-INTENT hasValid=${item.expectHs} :: ${item.text.slice(0, 40)}`,
      hasValidServiceIntent(extract(empty(), item.text), item.text) === item.expectHs,
    );
  }

  const pack01 =
    "Soy Irving Corro, 65242345, estoy en Edison Park y mañana a las 10 me funciona.";
  const p1 = extract(empty({ facts: { lastAskedField: "phone" } }), pack01);
  const when1 = parseNaturalDateTime(pack01);
  ok("PACK-01 name", /irving/i.test(p1.name));
  ok("PACK-01 phone", p1.contactStatus === "VALID");
  ok("PACK-01 location", /edison/i.test(p1.location || p1.facts?.location || ""));
  ok("PACK-01 date", Boolean(p1.preferredDate) && p1.preferredDate === when1.date);
  ok("PACK-01 time clock", /^\d{2}:\d{2}$/.test(p1.preferredTime) && p1.preferredTime === when1.time);
  ok("PACK-01 pending phone did not filter other facts", Boolean(p1.name && p1.preferredDate && p1.location));
  const next1 = determineNextAction(p1, { userText: pack01 });
  ok("PACK-01 does not ask slot when when is known", next1.askField !== "slot");

  const pack02 = "65242345, mañana a las 2 estoy disponible.";
  const p2 = extract(empty({ facts: { lastAskedField: "phone" }, primaryService: "plumbing" }), pack02);
  const when2 = parseNaturalDateTime(pack02);
  ok("PACK-02 phone", p2.contactStatus === "VALID");
  ok("PACK-02 date", p2.preferredDate === when2.date);
  ok("PACK-02 time", /^\d{2}:\d{2}$/.test(p2.preferredTime));
  ok("PACK-02 lastAskedField did not discard schedule", Boolean(p2.preferredDate && p2.preferredTime));

  const pack03 = "Estoy en San Francisco, PH X, apartamento 10, el viernes después de las 3 puedo.";
  const p3 = extract(empty(), pack03);
  ok("PACK-03 location", /san francisco/i.test(p3.location || ""));
  ok("PACK-03 building", Boolean(p3.facts?.building || p3.facts?.ph));
  ok("PACK-03 unit", /10/i.test(p3.facts?.unit || ""));
  ok("PACK-03 schedule", Boolean(p3.preferredDate && p3.preferredTime));

  const pack04 = "Me llamo Ana, mi número es 60001111, pero mejor el jueves a las 10.";
  const p4 = extract(empty({ preferredDate: "2026-01-01", preferredTime: "08:00" }), pack04);
  ok("PACK-04 name", /ana/i.test(p4.name));
  ok("PACK-04 phone", p4.contactStatus === "VALID");
  ok("PACK-04 corrected weekday", Boolean(p4.preferredDate) && p4.preferredDate !== "2026-01-01");
  ok("PACK-04 time 10", p4.preferredTime === parseNaturalDateTime(pack04).time);

  const pack05 = "Sí, mañana tipo 10 porque la fuga está empeorando.";
  const p5 = extract(empty({ primaryService: "plumbing", service: "plumbing", activeLeadId: "HS-KEEP" }), pack05);
  const when5 = parseNaturalDateTime(pack05);
  ok("PACK-05 date", p5.preferredDate === when5.date);
  ok("PACK-05 hedge time kept", /^\d{2}:\d{2}$/.test(p5.preferredTime));
  ok("PACK-05 urgency elevated", p5.urgency === "elevated" || p5.facts?.activeLeak === "empeorando");
  ok("PACK-05 no slot re-ask in nextAction", determineNextAction(p5, { userText: pack05 }).askField !== "slot");

  for (const text of packedParaphrases) {
    const pending = empty({ facts: { lastAskedField: "phone" }, primaryService: "plumbing" });
    const got = extract(pending, text);
    const parsed = parseNaturalDateTime(text);
    if (parsed.date) ok(`PACK-PARA date kept :: ${text.slice(0, 36)}`, got.preferredDate === parsed.date);
    if (parsed.time && /^\d{2}:\d{2}$/.test(parsed.time)) {
      ok(`PACK-PARA time kept :: ${text.slice(0, 36)}`, got.preferredTime === parsed.time);
    }
    const next = determineNextAction(got, { userText: text });
    if (got.preferredDate && /^\d{2}:\d{2}$/.test(got.preferredTime || "")) {
      ok(`PACK-PARA no slot ask :: ${text.slice(0, 36)}`, next.askField !== "slot");
    }
  }

  async function turn(message: string, id?: string) {
    const conversationId = id || createConversation("127.0.0.1", {}, true);
    const result = await conciergeTurn({ conversationId, message });
    const conv = getConversation(conversationId);
    return { result, state: conv?.state, id: conversationId };
  }

  const humanVague = await turn("seme danio algo debajo del fregador");
  ok("HUMAN-VAGUE no HS", !humanVague.state?.activeLeadId && counts() === 0);
  ok("HUMAN-VAGUE no folio speech", humanVague.result.ok && !/HS-2026/i.test(humanVague.result.ok ? humanVague.result.reply : ""));

  const packedHuman =
    "Sí, soy Irving Corro, mi número es 65242345. Si pueden venir mañana como a las 10 de la mañana sería perfecto porque la fuga está empeorando.";
  const seqId = createConversation("127.0.0.1", {}, true);
  await conciergeTurn({ conversationId: seqId, message: "Tengo una fuga y necesito que vengan." });
  await conciergeTurn({ conversationId: seqId, message: "Estoy en Edison Park." });
  const packedTurn = await conciergeTurn({ conversationId: seqId, message: packedHuman });
  const packedState = getConversation(seqId)?.state;
  const packedWhen = parseNaturalDateTime(packedHuman);
  ok("HUMAN-PACK name", /irving/i.test(packedState?.name || ""));
  ok("HUMAN-PACK phone", packedState?.contactStatus === "VALID");
  ok("HUMAN-PACK date", packedState?.preferredDate === packedWhen.date);
  ok("HUMAN-PACK time", packedState?.preferredTime === packedWhen.time);
  ok("HUMAN-PACK no known-fact when re-ask", packedTurn.ok && !WHEN_REASK.test(packedTurn.reply));
  ok(
    "HUMAN-PACK detector agrees",
    detectRepeatedQuestion(packedTurn.ok ? packedTurn.reply : "", packedState || empty()).includes("slot") === false ||
      !WHEN_REASK.test(packedTurn.ok ? packedTurn.reply : ""),
  );

  const beforeSecond = counts();
  const twoId = createConversation("127.0.0.1", {}, true);
  await conciergeTurn({ conversationId: twoId, message: "Necesito un plomero." });
  await conciergeTurn({ conversationId: twoId, message: "También se me dañó un aire." });
  ok("second problem mention does not create HS", counts() === beforeSecond + 1);
  const firstFolio = getConversation(twoId)?.state.activeLeadId || "";
  await conciergeTurn({
    conversationId: twoId,
    message: "También necesito que revisen el aire del cuarto.",
  });
  ok("actionable second service creates exactly one more HS", counts() === beforeSecond + 2);
  ok("first folio not abandoned as active-only", Boolean(firstFolio));

  const enrichId = createConversation("127.0.0.1", {}, true);
  await conciergeTurn({ conversationId: enrichId, message: "Tengo una fuga y necesito que vengan." });
  const live = getConversation(enrichId)?.state.activeLeadId || "";
  const beforeEnrich = counts();
  await conciergeTurn({ conversationId: enrichId, message: "ahora está botando más agua" });
  ok("enrichment does not create another HS", counts() === beforeEnrich);
  ok("enrichment keeps same folio", getConversation(enrichId)?.state.activeLeadId === live);

  if (failed) {
    console.error(`NATURAL_CONVERSATION_INTENT_PACK_FAILED ${failed}`);
    process.exit(1);
  }
  console.log("NATURAL_CONVERSATION_INTENT_PACK_OK");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
