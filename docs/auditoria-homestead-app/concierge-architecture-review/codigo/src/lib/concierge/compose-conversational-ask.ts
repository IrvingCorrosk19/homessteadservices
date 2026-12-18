/**
 * Conversational ASK_MISSING composer for the n8n tool path.
 * Separates "can upsert/book" (phone/location gates) from "can converse".
 * Decision is based on intent, new facts, and state — not phrase counters.
 */
import type { ConversationState } from "@/lib/concierge-store";
import { getPlaybook } from "@/lib/concierge/service-playbooks";
import { answerOperationsQuestion } from "@/lib/concierge/operations-qa";
import { applyNaturalStyleGuard } from "@/lib/concierge/natural-style";

export type ConversationalAskKind =
  | "missing"
  | "folio_continue"
  | "slots"
  | "lockout"
  | "digital_lock"
  | string;

export type ConversationalAskResult = {
  reply: string;
  missing: string[];
  nextQuestion: string;
  acknowledged: string[];
  contactDeferred: boolean;
  usedModel: boolean;
  branch: string;
};

const PHONE_DEFER_RE =
  /\b(antes\s+del\s+tel[eé]fono|todav[ií]a\s+no(\s+quiero)?(\s+dar)?|despu[eé]s\s+(te\s+)?(doy|paso|comparto)|luego\s+(te\s+)?(doy|paso)|no\s+quiero\s+dar\s+(mi\s+)?(n[uú]mero|tel[eé]fono)|prefiero\s+(no\s+dar|despu[eé]s)|sin\s+tel[eé]fono\s+por\s+ahora)\b/i;

const EXIT_RE =
  /\b(no\s+quiero\s+continuar|d[eé]jalo|olv[ií]dalo|no\s+gracias|ya\s+no|cancelar\s+esto|para\s+ya)\b/i;

const PROPERTY_LABEL: Record<string, string> = {
  apartment: "apartamento",
  apartamento: "apartamento",
  house: "casa",
  casa: "casa",
  ph: "PH",
  office: "oficina",
  commerce: "local",
};

function fold(text: string) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function detectPhoneDeferral(text: string): boolean {
  return PHONE_DEFER_RE.test(text);
}

export function detectExitIntent(text: string): boolean {
  return EXIT_RE.test(text);
}

/** Contact/location are only "missing for action" once there is a real service need. */
export function hasActionableNeed(state: ConversationState): boolean {
  const serviceId = String(state.primaryService || state.service || "").trim();
  const problem = String(state.problem || state.facts?.symptom || state.facts?.need || "").trim();
  return Boolean(
    state.activeLeadId ||
      (serviceId && serviceId !== "unknown" && serviceId !== "other") ||
      problem.length >= 8,
  );
}

export function buildStructuredContext(state: ConversationState, lastUserText = "") {
  const serviceId = state.primaryService || state.service || "";
  const playbook = getPlaybook(serviceId);
  const propertyRaw = state.propertyType || state.facts?.propertyType || "";
  const duration = state.facts?.duration || "";
  const problemLocation =
    state.facts?.problemLocation ||
    (/\blavamanos|fregador|fregad|ba[nñ]o|cocina|tuber/i.test(state.problem || lastUserText)
      ? extractProblemLocation(state.problem || lastUserText)
      : "");
  const actionable = hasActionableNeed(state);
  const missing: string[] = [];
  // Without a need, asking for phone is form-behavior — ask for the need first.
  if (!actionable) {
    missing.push("necesidad");
  } else {
    if (state.contactStatus !== "VALID") missing.push("teléfono");
    if (!state.location?.trim()) missing.push("zona");
  }
  const contactDeferred =
    state.facts?.contactDeferred === "1" || detectPhoneDeferral(lastUserText);

  return {
    servicio: playbook.label || serviceId || "",
    serviceId,
    problema: (state.problem || state.facts?.symptom || state.facts?.need || "").slice(0, 240),
    ubicacionProblema: problemLocation,
    tipoPropiedad: PROPERTY_LABEL[propertyRaw] || propertyRaw || "",
    antiguedad: duration,
    contacto: state.contactStatus === "VALID" ? "válido" : "faltante",
    zona: state.location?.trim() || "",
    datosFaltantes: missing,
    accionPendiente: state.activeLeadId
      ? "continuar_solicitud"
      : !actionable
        ? "comprender_necesidad"
        : missing.includes("teléfono") || missing.includes("zona")
          ? "recopilar_datos"
          : "crear_solicitud",
    contactDeferred,
    folio: state.activeLeadId || "",
  };
}

function extractProblemLocation(text: string): string {
  const blob = fold(text);
  if (/debajo del lavamanos|bajo el lavamanos|lavamanos/.test(blob)) return "debajo del lavamanos";
  if (/fregador|fregad/.test(blob)) return "debajo del fregador";
  if (/en el ba[nñ]o|del ba[nñ]o/.test(blob)) return "en el baño";
  if (/en la cocina/.test(blob)) return "en la cocina";
  return "";
}

/** Facts newly visible after this user turn (for acknowledgment). */
export function detectNewFactsForAck(
  prior: ConversationState | null | undefined,
  next: ConversationState,
  lastUserText: string,
): string[] {
  const ack: string[] = [];
  const priorProp = prior?.propertyType || prior?.facts?.propertyType || "";
  const nextProp = next.propertyType || next.facts?.propertyType || "";
  if (nextProp && nextProp !== priorProp) {
    ack.push(PROPERTY_LABEL[nextProp] || nextProp);
  } else if (!priorProp && /\bapartamento|apto|casa|ph\b/i.test(lastUserText)) {
    const pt = extractPropertyLabelFromText(lastUserText);
    if (pt) ack.push(pt);
  }

  const priorDur = prior?.facts?.duration || "";
  const nextDur = next.facts?.duration || "";
  if (nextDur && nextDur !== priorDur) {
    ack.push(nextDur.includes("noche") ? nextDur : softenDuration(nextDur, lastUserText));
  } else if (!priorDur && /ayer|anoche|empez/i.test(lastUserText)) {
    const d = softenDuration(nextDur || "desde ayer", lastUserText);
    if (d) ack.push(d);
  }

  const locProb = extractProblemLocation(next.problem || lastUserText);
  if (locProb && !prior?.facts?.problemLocation) {
    // Only echo if the user just mentioned it or we newly stored it
    if (/lavamanos|fregador|ba[nñ]o|cocina/i.test(lastUserText) || !prior?.problem) {
      ack.push(locProb);
    }
  }

  const priorLoc = (prior?.location || "").trim();
  const nextLoc = (next.location || "").trim();
  if (nextLoc && nextLoc !== priorLoc) ack.push(`zona ${nextLoc}`);

  return [...new Set(ack)].slice(0, 4);
}

function extractPropertyLabelFromText(text: string): string {
  if (/\bapartamento|apto\b/i.test(text)) return "apartamento";
  if (/\bcasa\b/i.test(text)) return "casa";
  if (/\bph\b/i.test(text)) return "PH";
  return "";
}

function softenDuration(duration: string, lastUserText: string): string {
  if (/anoche|en la noche|por la noche/i.test(lastUserText)) return "que empezó anoche";
  if (/desde ayer|ayer/.test(fold(duration)) || /ayer/.test(fold(lastUserText))) {
    return "que empezó ayer";
  }
  return duration;
}

function lastAskedField(state: ConversationState): string {
  return (state.facts?.lastAskedField || "").trim();
}

function contactAskCount(state: ConversationState): number {
  const n = Number(state.facts?.contactAskCount || "0");
  return Number.isFinite(n) ? n : 0;
}

function chooseNextQuestion(
  state: ConversationState,
  ctx: ReturnType<typeof buildStructuredContext>,
  lastUserText: string,
): { field: string; question: string; branch: string } {
  if (
    detectExitIntent(lastUserText) ||
    /\b(solo\s+estaba\s+consultando|solo\s+consultaba|era\s+solo\s+una\s+consulta|gracias,?\s*eso\s+es\s+todo)\b/i.test(
      lastUserText,
    )
  ) {
    return {
      field: "exit",
      question:
        "Con gusto. Si más adelante quieres coordinar un servicio, aquí estoy. No dejo ninguna solicitud abierta solo por esta consulta.",
      branch: "exit_offer",
    };
  }

  const ops = answerOperationsQuestion(lastUserText);
  if (ops.handled) {
    // Informational answer first — do not force contact when still exploring.
    if (!hasActionableNeed(state)) {
      return {
        field: "none",
        question: `${ops.reply} Si quieres, cuéntame el caso concreto y te ayudo a coordinarlo.`,
        branch: "ops_catalog_orient",
      };
    }
    if (ctx.datosFaltantes.includes("zona") && lastAskedField(state) !== "location") {
      return {
        field: "location",
        question: `${ops.reply} Mientras tanto, ¿en qué zona o barrio estás?`,
        branch: "ops_then_location",
      };
    }
    if (ctx.contactDeferred || contactAskCount(state) >= 1) {
      return {
        field: "none",
        question: `${ops.reply} Cuando quieras seguimos con la coordinación; no hace falta el teléfono en este momento.`,
        branch: "ops_respect_defer",
      };
    }
    return {
      field: "phone",
      question: `${ops.reply} Si quieres que el equipo te contacte para cotizar en sitio, ¿me dejas un teléfono? Si prefieres después, también está bien.`,
      branch: "ops_then_soft_phone",
    };
  }

  // No actionable need yet → understand first (not contact capture).
  if (!hasActionableNeed(state)) {
    if (
      /^(hola|buenas|buenos\s+d[ií]as|buenas\s+tardes|buenas\s+noches|hey|saludos)([\s!.?]*)$/i.test(
        lastUserText.trim(),
      )
    ) {
      return {
        field: "service",
        question: "Hola, soy el asesor virtual de Homestead. ¿En qué servicio te puedo ayudar hoy?",
        branch: "greet_open",
      };
    }
    return {
      field: "service",
      question:
        "Cuéntame qué está pasando en tu hogar o propiedad: una reparación, un mantenimiento o algo que quieras instalar.",
      branch: "ask_need_before_contact",
    };
  }

  // Prefer zona when phone deferred or already asked recently.
  if (
    ctx.datosFaltantes.includes("zona") &&
    (ctx.contactDeferred || contactAskCount(state) >= 1 || lastAskedField(state) === "phone")
  ) {
    return {
      field: "location",
      question: ctx.contactDeferred
        ? "Entendido con el teléfono. ¿En qué zona o barrio estás?"
        : "¿En qué zona o barrio estás? Con eso el equipo puede orientarte mejor.",
      branch: "ask_location_after_defer_or_phone",
    };
  }

  if (ctx.datosFaltantes.includes("zona") && !ctx.datosFaltantes.includes("teléfono")) {
    return {
      field: "location",
      question: "¿En qué zona o barrio estás?",
      branch: "ask_location",
    };
  }

  if (ctx.datosFaltantes.includes("teléfono")) {
    if (ctx.contactDeferred) {
      if (ctx.datosFaltantes.includes("zona")) {
        return {
          field: "location",
          question: "Entendido, el teléfono puede ser después. ¿En qué zona o barrio estás?",
          branch: "defer_phone_ask_location",
        };
      }
      return {
        field: "none",
        question:
          "Sin problema con el teléfono por ahora. Un número solo sirve para confirmar la visita contigo. Si prefieres, retoma más tarde o usa el formulario del sitio.",
        branch: "defer_phone_soft",
      };
    }
    // Soft first ask vs re-ask with purpose (not a rotating counter of canned lines).
    if (contactAskCount(state) === 0 && lastAskedField(state) !== "phone") {
      return {
        field: "phone",
        question:
          "Para que el equipo pueda contactarte y coordinar la visita, ¿me compartes un teléfono? Si prefieres darlo después, dímelo y seguimos con lo demás.",
        branch: "ask_phone_with_purpose",
      };
    }
    if (ctx.datosFaltantes.includes("zona")) {
      return {
        field: "location",
        question: "Mientras tanto, ¿en qué zona o barrio estás?",
        branch: "phone_pending_ask_location",
      };
    }
    return {
      field: "phone",
      question:
        "Cuando te sientas cómodo, un teléfono nos ayuda a confirmar la visita contigo. Si quieres, también puedes escribir por el WhatsApp oficial o el formulario del sitio.",
      branch: "soft_phone_with_exit",
    };
  }

  if (state.bookingIntent || /\bagendar|cita|visita|disponib/i.test(lastUserText)) {
    return {
      field: "slot",
      question: "¿Qué día y franja horaria te conviene para la visita?",
      branch: "ask_slot",
    };
  }

  if (ctx.folio) {
    return {
      field: "slot",
      question: "¿Qué día y franja te conviene para la visita, o prefieres que el equipo te contacte?",
      branch: "folio_ask_slot_or_contact",
    };
  }
  if (!ctx.datosFaltantes.includes("teléfono") && !ctx.datosFaltantes.includes("zona")) {
    return {
      field: "confirm_create",
      question: "Con lo que ya me diste puedo registrar la solicitud. ¿La dejo creada?",
      branch: "ready_to_create",
    };
  }
  return {
    field: "none",
    question: "¿Quieres indicar un horario de visita, o seguimos con los datos que faltan?",
    branch: "advance_or_slot",
  };
}

function buildAckPrefix(acknowledged: string[], _ctx: ReturnType<typeof buildStructuredContext>): string {
  if (!acknowledged.length) {
    return "";
  }
  // Specific, brief — avoid robotic "Entendido/Perfecto" openers.
  const bits = acknowledged.filter((a) => !/^zona /i.test(a));
  if (!bits.length) return "";
  if (bits.length === 1) return `Anoto: ${bits[0]}.`;
  if (bits.length === 2) return `Anoto ${bits[0]} y ${bits[1]}.`;
  return `Anoto ${bits.slice(0, -1).join(", ")} y ${bits[bits.length - 1]}.`;
}

function folioIntro(folio: string, serviceLabel: string): string {
  if (!folio) return "";
  const svc = serviceLabel ? ` de ${serviceLabel}` : "";
  return `Tu solicitud${svc} quedó con folio ${folio}.`;
}

/**
 * Compose a natural ASK reply from structured state + last user text.
 * Does not claim a saved request unless folio is present.
 */
export function composeConversationalAsk(input: {
  state: ConversationState;
  kind: ConversationalAskKind;
  lastUserText?: string;
  priorState?: ConversationState | null;
  folioIntroLine?: string;
}): ConversationalAskResult {
  const lastUserText = (input.lastUserText || input.state.facts?.lastUserText || "").trim();
  const ctx = buildStructuredContext(input.state, lastUserText);
  const missing = ctx.datosFaltantes;
  const fromTurn = (input.state.facts?.turnAckFacts || "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
  // Only fall back to diff-based ack when we have a real prior snapshot.
  // Without prior, empty turnAckFacts means "nothing new this turn".
  const acknowledged = fromTurn.length
    ? fromTurn
    : input.priorState
      ? detectNewFactsForAck(input.priorState, input.state, lastUserText)
      : [];

  if (input.kind === "greet" || input.kind === "GREET") {
    return {
      reply: "Hola, soy el asesor virtual de Homestead. ¿En qué servicio te puedo ayudar hoy?",
      missing,
      nextQuestion: "service",
      acknowledged,
      contactDeferred: ctx.contactDeferred,
      usedModel: false,
      branch: "greet_only",
    };
  }
  if (input.kind === "lockout") {
    return {
      reply:
        "Para registrar la apertura necesito un teléfono de contacto y la zona. No te pido fotos del interior si no puedes entrar.",
      missing,
      nextQuestion: "phone_location",
      acknowledged,
      contactDeferred: ctx.contactDeferred,
      usedModel: false,
      branch: "lockout_template",
    };
  }
  if (input.kind === "digital_lock") {
    return {
      reply:
        "Para la cerradura digital me ayudan fotos del frente, el interior y el canto de la puerta cuando puedas obtenerlas. ¿Me compartes un teléfono y la zona?",
      missing,
      nextQuestion: "phone_location",
      acknowledged,
      contactDeferred: ctx.contactDeferred,
      usedModel: false,
      branch: "digital_lock_template",
    };
  }

  const chosen = chooseNextQuestion(input.state, ctx, lastUserText);
  const ack = buildAckPrefix(acknowledged, ctx);
  let body = chosen.question;

  if (input.kind === "folio_continue") {
    const intro =
      input.folioIntroLine ||
      folioIntro(String(input.state.activeLeadId || ""), ctx.servicio);
    body = [intro, ack, chosen.question].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  } else if (input.kind === "missing" || !input.kind) {
    // Gathering note only while capturing facts for an actionable case — not catalog/FAQ turns.
    const informationalBranch = /ops_catalog|ops_respect|exit_|greet_|ask_need_before/i.test(
      chosen.branch,
    );
    const gatheringNote =
      !informationalBranch &&
      !input.state.activeLeadId &&
      hasActionableNeed(input.state) &&
      (acknowledged.length > 0 || lastUserText.length > 20)
        ? "Voy recopilando los datos para coordinar."
        : "";
    body = [ack, gatheringNote, chosen.question]
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ")
      .replace(/\.\s*\./g, ".")
      .trim();
  }

  const guarded = applyNaturalStyleGuard(body, input.state, { bookedThisTurn: false });
  return {
    reply: guarded.reply || body,
    missing,
    nextQuestion: chosen.field,
    acknowledged,
    contactDeferred: ctx.contactDeferred,
    usedModel: false,
    branch: chosen.branch,
  };
}

/** Patch facts after composing (ask counters, deferral, problem location). */
export function conversationalAskStatePatch(
  state: ConversationState,
  result: ConversationalAskResult,
  lastUserText: string,
): ConversationState {
  const facts = { ...(state.facts || {}) };
  facts.lastUserText = lastUserText.slice(0, 500);
  facts.lastAskBranch = result.branch;
  facts.lastAskedField = result.nextQuestion;
  if (result.contactDeferred || detectPhoneDeferral(lastUserText)) {
    facts.contactDeferred = "1";
  }
  const loc = extractProblemLocation(state.problem || lastUserText);
  if (loc) facts.problemLocation = loc;
  if (result.nextQuestion === "phone") {
    facts.contactAskCount = String(contactAskCount(state) + 1);
  }
  if (result.acknowledged.length) {
    facts.lastAck = result.acknowledged.join("|").slice(0, 200);
  }
  // Clear per-turn ack so the next message does not re-echo the same facts.
  facts.turnAckFacts = "";
  return { ...state, facts };
}
