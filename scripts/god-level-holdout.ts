/**
 * Holdout batches A/B/C generated after firewall freeze.
 * Not copied into production modules.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { authorizeConversationAction } from "../src/lib/concierge/conversation-action-gate";
import type { ConversationState } from "../src/lib/concierge-store";

const dataDir = mkdtempSync(join(tmpdir(), "hs-holdout-"));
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

type Case = { batch: "A" | "B" | "C"; text: string; expectCreate: boolean };

const cases: Case[] = [
  { batch: "A", text: "qué oficios manejan ustedes en panama", expectCreate: false },
  { batch: "A", text: "ando checando si cubren casa y ph", expectCreate: false },
  { batch: "A", text: "el lavaplatos amaneció raro", expectCreate: false },
  { batch: "A", text: "necesito que vengan a ver el lavaplatos", expectCreate: true },
  { batch: "A", text: "el minisplit del cuarto no baja", expectCreate: false },
  { batch: "A", text: "ocupo que revisen el minisplit del cuarto", expectCreate: true },
  { batch: "A", text: "cuanto sale mas o menos una visita de pintura", expectCreate: false },
  { batch: "A", text: "quiero que pinten dos recamaras", expectCreate: true },
  { batch: "A", text: "instalan chapas o solo las venden", expectCreate: false },
  { batch: "A", text: "necesito que instalen una chapa en la puerta", expectCreate: true },
  { batch: "A", text: "hola buenas tardes", expectCreate: false },
  { batch: "A", text: "me ayudas a entender que cubren", expectCreate: false },
  { batch: "A", text: "se oye un goteo de madrugada", expectCreate: false },
  { batch: "A", text: "manden tecnico para esa fuga", expectCreate: true },
  { batch: "A", text: "trabajan el interior del pais", expectCreate: false },
  { batch: "A", text: "requiero un electricista en betania", expectCreate: true },
  { batch: "A", text: "el breaker a veces calienta, que sera", expectCreate: false },
  { batch: "A", text: "necesito que vengan a cambiar el breaker", expectCreate: true },
  { batch: "A", text: "estoy viendo opciones de mantenimiento", expectCreate: false },
  { batch: "A", text: "necesito mantenimiento para dos aires", expectCreate: true },
  { batch: "A", text: "una pared suda un poco", expectCreate: false },
  { batch: "A", text: "pueden venir a revisar la humedad de la pared", expectCreate: true },
  { batch: "A", text: "aceptan fotos por el chat", expectCreate: false },
  { batch: "A", text: "quiero un plomero ya", expectCreate: true },
  { batch: "A", text: "solo consultaba horarios de atencion", expectCreate: false },
  { batch: "A", text: "agendemos revision del split", expectCreate: true },
  { batch: "A", text: "el inodoro hace burbujas", expectCreate: false },
  { batch: "A", text: "ocupo plomero para el inodoro", expectCreate: true },
  { batch: "A", text: "me puedes decir si van a oficinas", expectCreate: false },
  { batch: "A", text: "necesito que vengan a la oficina por una fuga", expectCreate: true },
  { batch: "A", text: "kiero saber de pintura nomas", expectCreate: false },
  { batch: "A", text: "nesesito q me revisen el aire", expectCreate: true },
  { batch: "A", text: "mañana te confirmo si sigo", expectCreate: false },
  { batch: "A", text: "mañana puedo, necesito que vengan", expectCreate: true },
  { batch: "B", text: "catalogo de servicios porfa", expectCreate: false },
  { batch: "B", text: "el piso de la cocina amanecio mojado", expectCreate: false },
  { batch: "B", text: "necesito que vengan porque el piso esta mojado", expectCreate: true },
  { batch: "B", text: "el split enciende y se apaga", expectCreate: false },
  { batch: "B", text: "quiero que revisen el split que se apaga", expectCreate: true },
  { batch: "B", text: "cotizando cerraduras digitales", expectCreate: false },
  { batch: "B", text: "quiero instalar una cerradura digital", expectCreate: true },
  { batch: "B", text: "atienden costa del este?", expectCreate: false },
  { batch: "B", text: "ocupo un pintor en costa del este", expectCreate: true },
  { batch: "B", text: "tengo una duda de cobertura", expectCreate: false },
  { batch: "B", text: "hay que cambiar un tomacorriente", expectCreate: true },
  { batch: "B", text: "parece condensacion atras del equipo", expectCreate: false },
  { batch: "B", text: "vengan a chequear el equipo de aire", expectCreate: true },
  { batch: "B", text: "buenos dias, consulta rapida", expectCreate: false },
  { batch: "B", text: "busco un cerrajero para hoy", expectCreate: true },
  { batch: "B", text: "el calentador suena feo", expectCreate: false },
  { batch: "B", text: "necesito que reparen el calentador", expectCreate: true },
  { batch: "B", text: "ustedes hacen electricidad residencial?", expectCreate: false },
  { batch: "B", text: "necesito un electricista residencial", expectCreate: true },
  { batch: "B", text: "humedad detras del mueble, que opinan", expectCreate: false },
  { batch: "B", text: "pueden pasar a reparar esa humedad", expectCreate: true },
  { batch: "B", text: "quiero informacion de aires", expectCreate: false },
  { batch: "B", text: "mandame un tecnico de aire", expectCreate: true },
  { batch: "B", text: "el desague tarda", expectCreate: false },
  { batch: "B", text: "ocupo que reparen el desague lento", expectCreate: true },
  { batch: "B", text: "no me crees otra", expectCreate: false },
  { batch: "B", text: "cancela la del aire y no me crees otra", expectCreate: false },
  { batch: "B", text: "cuantas solicitudes tengo", expectCreate: false },
  { batch: "B", text: "cual es la de plomeria", expectCreate: false },
  { batch: "B", text: "seme daño el fregador, que puede ser", expectCreate: false },
  { batch: "B", text: "kiero cancelar la del aire pero la otra no", expectCreate: false },
  { batch: "B", text: "mejor alas 3, ya les di el telefono", expectCreate: false },
  { batch: "B", text: "necesito que vengan por una tubería que bota", expectCreate: true },
  { batch: "C", text: "estoy sondeando proveedores", expectCreate: false },
  { batch: "C", text: "el cuarto frio no esta igual", expectCreate: false },
  { batch: "C", text: "requiero que revisen el aire del cuarto", expectCreate: true },
  { batch: "C", text: "la pared suda por las mañanas", expectCreate: false },
  { batch: "C", text: "necesito visita para esa humedad", expectCreate: true },
  { batch: "C", text: "dan soporte a locales", expectCreate: false },
  { batch: "C", text: "necesito un plomero en un local", expectCreate: true },
  { batch: "C", text: "abajo del lavaplatos se siente raro", expectCreate: false },
  { batch: "C", text: "ocupo que vengan abajo del lavaplatos", expectCreate: true },
  { batch: "C", text: "me pasas el abanico de especialidades", expectCreate: false },
  { batch: "C", text: "quiero que me instalen el minisplit", expectCreate: true },
  { batch: "C", text: "el tubo parece suelto", expectCreate: false },
  { batch: "C", text: "hay que revisar una fuga y vengan", expectCreate: true },
  { batch: "C", text: "solo queria saber si cubren ph", expectCreate: false },
  { batch: "C", text: "urge que vengan por la fuga", expectCreate: true },
  { batch: "C", text: "el aire prende y se apaga solo, es grave?", expectCreate: false },
  { batch: "C", text: "manden tecnico, el aire no da frio", expectCreate: true },
  { batch: "C", text: "pintan interiores nomas o tambien afuera", expectCreate: false },
  { batch: "C", text: "quiero que pinten interiores y afuera", expectCreate: true },
  { batch: "C", text: "una puerta se tranca, ustedes ven eso?", expectCreate: false },
  { batch: "C", text: "necesito un cerrajero para la puerta que se tranca", expectCreate: true },
  { batch: "C", text: "el viernes te digo si agendamos", expectCreate: false },
  { batch: "C", text: "el viernes puedo, necesito que vengan", expectCreate: true },
  { batch: "C", text: "gracias", expectCreate: false },
  { batch: "C", text: "ok", expectCreate: false },
  { batch: "C", text: "apartamento 114, estoy preguntando cobertura", expectCreate: false },
  { batch: "C", text: "somos 3 en la casa, ¿hacen pintura?", expectCreate: false },
  { batch: "C", text: "podrian venir a ver el inodoro tapado", expectCreate: true },
  { batch: "C", text: "me hace falta un tecnico de aire", expectCreate: true },
  { batch: "C", text: "estoy averiguando cerraduras", expectCreate: false },
  { batch: "C", text: "quiero solicitar un cerrajero", expectCreate: true },
  { batch: "C", text: "andenme el listado de oficios", expectCreate: false },
  { batch: "C", text: "necesito que vengan a revisar el goteo", expectCreate: true },
];

ok("holdout size >= 100", cases.length >= 100);

const batchFail: Record<string, number> = { A: 0, B: 0, C: 0 };
for (const item of cases) {
  const allowed = authorizeConversationAction("CREATE_REQUEST", { text: item.text, state: empty() }).allowed;
  const pass = allowed === item.expectCreate;
  if (!pass) batchFail[item.batch] += 1;
  ok(`HOLDOUT-${item.batch} create=${item.expectCreate} :: ${item.text.slice(0, 48)}`, pass);
}

ok("HOLDOUT A hard-gate", batchFail.A === 0);
ok("HOLDOUT B hard-gate", batchFail.B === 0);
ok("HOLDOUT C hard-gate", batchFail.C === 0);

if (failed) {
  console.error(`GOD_LEVEL_HOLDOUT_FAILED ${failed} A=${batchFail.A} B=${batchFail.B} C=${batchFail.C}`);
  process.exit(1);
}
console.log(`GOD_LEVEL_HOLDOUT_OK A=${batchFail.A} B=${batchFail.B} C=${batchFail.C}`);
