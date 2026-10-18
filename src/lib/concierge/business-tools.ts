/**
 * Authenticated business-tool facade for n8n / local coordinator.
 * AI proposes; these functions validate and execute. No direct SQL from the model.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { classifyPhone } from "@/lib/phone";
import { conciergeInternalSecret, isConciergeDryRun } from "@/lib/concierge-flags";
import { addMessage, getConversation, touchConversation, type ConversationState } from "@/lib/concierge-store";
import { detectServices } from "@/lib/concierge/playbook-engine";
import {
  ensureActiveServiceRequest,
  syncServiceRequestFromState,
  buildRequestCard,
  requestFolioIntro,
} from "@/lib/concierge/service-request-lifecycle";
import {
  authorizeConversationAction,
  resolveTurnIntent,
  buildTurnActionPlan,
  type ConversationActionAuthorization,
} from "@/lib/concierge/conversation-action-gate";
import { markActiveRequest } from "@/lib/concierge/conversation-reset";
import { applyPackedExtraction, isProblemPlaceNotZone } from "@/lib/concierge/packed-extraction";
import { classifyActionableServiceIntent } from "@/lib/concierge/actionable-intent";
import { isBusinessContactQuestion, formatBusinessContactReply, getBusinessContactChannels } from "@/lib/concierge/business-contact";
import { checkAvailability } from "@/lib/concierge-availability";
import { executeConciergeTool, type ToolContext } from "@/lib/concierge-tools";
import { cancelServiceRequest } from "@/lib/service-request-cancellation";
import { getHomesteadDb, getRequestByPublicId } from "@/lib/service-requests";
import { getAppointment, getActiveAppointmentIdForLead } from "@/lib/revenue-store";
import {
  bumpConversationStateVersion,
  getConversationStateVersion,
  getTurn,
  updateTurn,
  shouldAcceptTurnResult,
} from "@/lib/concierge/turn-store";
import type { StructuredIntent, ToolResultEnvelope, TurnReplyPayload } from "@/lib/concierge/turn-protocol";
import { detectLockoutIntent } from "@/lib/service-requirements";
import { detectDigitalLockPurchaseIntent } from "@/lib/concierge/digital-lock-intent";
import { buildSessionSnapshot } from "@/lib/concierge-transaction";
import { getPlaybook } from "@/lib/concierge/service-playbooks";
import {
  composeConversationalAsk,
  conversationalAskStatePatch,
  detectPhoneDeferral,
  buildStructuredContext,
  detectNewFactsForAck,
  hasActionableNeed,
} from "@/lib/concierge/compose-conversational-ask";
import { maybeLogContactBeforeNeed } from "@/lib/concierge/supervised-improvement";
import {
  clientAffirmsCancellation,
  clientAffirmsSecondService,
  clientDeniesCancellation,
  clientNamedRescheduleTarget,
  clientSelectedOfferedSlot,
  createPendingCancelAuth,
  parsePendingCancelAuth,
  requestVisibleToConversation,
  serializePendingCancelAuth,
  verifyCancelConfirmation,
} from "@/lib/concierge/operation-auth";
import { hasRescheduleSignal } from "@/lib/concierge/canonical-state";

export function verifyInternalAuth(headerValue: string | null | undefined): boolean {
  const expected = conciergeInternalSecret();
  if (!expected) return false;
  const got = String(headerValue || "").trim();
  if (!got) return false;
  const a = createHash("sha256").update(got).digest();
  const b = createHash("sha256").update(expected).digest();
  try {
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function toolContext(
  conversationId: string,
  state: ConversationState,
  leadId: string,
): ToolContext {
  return {
    conversationId,
    state,
    leadId,
    summary: "",
    utm: {},
    bookedThisTurn: false,
    lastSlots: [],
  };
}

function fail(
  tool: string,
  code: string,
  message: string,
  data?: Record<string, unknown>,
): ToolResultEnvelope {
  return { ok: false, tool, code, message, ...(data ? { data } : {}) };
}

function ok(tool: string, data: Record<string, unknown>, extra?: Partial<ToolResultEnvelope>): ToolResultEnvelope {
  return { ok: true, tool, data, ...extra };
}

/** Build deny-cancel copy from persisted request/appointment — never invent status. */
export function buildPersistedCancelDenyReply(conversationId: string): string {
  const conv = getConversation(conversationId);
  if (!conv) return "Entendido, no cancelo nada.";
  const leadId = conv.state.activeLeadId || "";
  const apptId = conv.state.appointmentId || "";
  let reqOpen = false;
  let reqId = "";
  if (leadId && !leadId.startsWith("DRY-")) {
    const row = getRequestByPublicId(leadId);
    if (row && !/^(CANCELLED|COMPLETED)$/i.test(String(row.status || ""))) {
      reqOpen = true;
      reqId = row.publicId;
    }
  }
  let apptLive: { date: string; startTime: string } | null = null;
  if (apptId) {
    const appt = getAppointment(apptId);
    if (appt && !/^(CANCELLED|COMPLETED)$/i.test(String(appt.status || ""))) {
      apptLive = { date: appt.date, startTime: appt.startTime };
    }
  }
  if (!reqOpen && !apptLive) {
    return "Entendido, no cancelo nada. En este momento no hay una cita ni una solicitud activa que cancelar.";
  }
  if (reqOpen && apptLive) {
    return `Entendido, no cancelo nada. Tu solicitud ${reqId} y la cita del ${apptLive.date} a las ${apptLive.startTime} siguen activas.`;
  }
  if (apptLive) {
    return `Entendido, no cancelo nada. Tu cita del ${apptLive.date} a las ${apptLive.startTime} sigue activa.`;
  }
  return `Entendido, no cancelo nada. Tu solicitud ${reqId} sigue abierta.`;
}

export function toolGetContext(conversationId: string): ToolResultEnvelope {
  const conv = getConversation(conversationId);
  if (!conv) return fail("get_context", "not_found", "Conversación no encontrada");
  const state = conv.state;
  const biz = getBusinessContactChannels();
  return ok("get_context", {
    conversationId,
    leadPublicId: conv.leadPublicId || state.activeLeadId || "",
    appointmentId: state.appointmentId || "",
    name: state.name || "",
    phoneStatus: state.contactStatus,
    phoneMasked: state.phone ? `***${String(state.phone).slice(-4)}` : "",
    location: state.location || "",
    service: state.primaryService || state.service || "",
    problem: state.problem || "",
    photoCount: state.photoCount || 0,
    lockout: state.facts?.serviceIntent === "lockout" || state.facts?.lockedOut === "1",
    pendingConfirmation: state.facts?.pendingConfirmation || "",
    offeredSlots: state.offeredSlots || [],
    businessContactConfigured: biz.anyVerified,
    // Never expose raw customer phone as business fields
    businessPhoneConfigured: Boolean(biz.phone),
    businessWhatsappConfigured: Boolean(biz.whatsappDisplay),
  });
}

export function toolInterpret(conversationId: string, text: string): ToolResultEnvelope {
  const conv = getConversation(conversationId);
  if (!conv) return fail("interpret", "not_found", "Conversación no encontrada");
  const priorState: ConversationState = {
    ...conv.state,
    facts: { ...(conv.state.facts || {}) },
  };
  const priorService = conv.state.primaryService || conv.state.service || "";
  const priorLead = conv.state.activeLeadId || "";
  let state = applyPackedExtraction(conv.state, text);
  const services = detectServices(text);
  // Never let packed extraction silently switch service on an active HS.
  if (priorLead && priorService && services[0] && services[0] !== priorService) {
    state = { ...state, primaryService: priorService, service: priorService };
  }
  const intent = classifyActionableServiceIntent(text, state);
  const missing: string[] = [];
  if (state.contactStatus !== "VALID") missing.push("phone");
  if (!state.location?.trim()) missing.push("location");
  if (!(state.primaryService || state.service || services[0])) missing.push("service");
  const turnAck = detectNewFactsForAck(priorState, state, text);
  const facts: Record<string, string> = {
    ...(state.facts || {}),
    lastUserText: text.slice(0, 500),
    turnAckFacts: turnAck.join("|").slice(0, 240),
  };
  if (detectPhoneDeferral(text)) facts.contactDeferred = "1";
  if (/\blavamanos|fregador|fregad/i.test(text)) {
    facts.problemLocation = /debajo|bajo/i.test(text) ? "debajo del lavamanos" : "lavamanos";
  }
  state = { ...state, facts };
  const structured: StructuredIntent = {
    primaryIntent: intent.primaryIntent,
    createServiceRequest: intent.createServiceRequest || detectLockoutIntent(text),
    informationalOnly: intent.informationalOnly,
    cancelRequest: /\b(cancel|cancelar|anular)\b/i.test(text) && /\b(solicitud|pedido|todo)\b/i.test(text),
    cancelAppointmentOnly: /\b(cancel|cancelar)\b/i.test(text) && /\b(cita|visita|horario)\b/i.test(text),
    reschedule: /\b(reprogram|cambiar\s+(la\s+)?(cita|hora|fecha))\b/i.test(text),
    humanHandoff: /\b(humano|asesor|persona|agente)\b/i.test(text),
    businessContactQuestion: isBusinessContactQuestion(text),
    extracted: {
      name: state.name || undefined,
      phone: state.contactStatus === "VALID" ? "[valid]" : undefined,
      location: state.location || undefined,
      service: state.primaryService || state.service || services[0] || undefined,
      problem: state.problem || text.slice(0, 240),
      preferredDate: state.preferredDate || undefined,
      preferredTime: state.preferredTime || undefined,
    },
    missingFields: missing,
    confidence: intent.createServiceRequest ? "high" : intent.informationalOnly ? "medium" : "low",
  };
  touchConversation(conversationId, { state });
  const ctx = buildStructuredContext(state, text);
  return ok("interpret", {
    intent: structured as unknown as Record<string, unknown>,
    context: ctx as unknown as Record<string, unknown>,
    modelCalled: false,
  });
}

export function toolSaveFacts(
  conversationId: string,
  patch: Partial<Pick<ConversationState, "name" | "phone" | "location" | "problem" | "primaryService" | "service">>,
): ToolResultEnvelope {
  const conv = getConversation(conversationId);
  if (!conv) return fail("save_facts", "not_found", "Conversación no encontrada");
  const priorService = conv.state.primaryService || conv.state.service || "";
  let state = { ...conv.state, facts: { ...(conv.state.facts || {}) } };
  if (patch.name?.trim()) state.name = patch.name.trim();
  if (patch.location?.trim()) {
    const loc = patch.location.trim();
    // Model must not store room/fixture as geographic location.
    if (isProblemPlaceNotZone(loc)) {
      state.facts = {
        ...state.facts,
        problemLocation: state.facts.problemLocation || loc,
      };
    } else {
      const unitHit = loc.match(/\b(?:apto|apartamento|unidad|apt\.?)\s*([A-Za-z0-9\-]+)/i);
      const geo = loc
        .replace(/[,\s]*\b(?:apto|apartamento|unidad|apt\.?)\s*[A-Za-z0-9\-]+\s*$/i, "")
        .replace(/^en\s+/i, "")
        .trim();
      state.location = geo || loc;
      state.facts = { ...state.facts, location: state.location };
      if (unitHit?.[1]) {
        state.facts.unit = unitHit[1].toUpperCase();
        state.facts.apartment = unitHit[1].toUpperCase();
      }
    }
  }
  if (patch.problem?.trim()) state.problem = patch.problem.trim();
  if (patch.primaryService?.trim()) {
    state.primaryService = patch.primaryService.trim();
    state.service = patch.primaryService.trim();
  } else if (patch.service?.trim()) {
    state.service = patch.service.trim();
    if (!state.primaryService) state.primaryService = patch.service.trim();
  }
  if (patch.phone?.trim()) {
    const phone = classifyPhone(patch.phone);
    if (phone.status === "VALID") {
      state.phone = phone.e164 || phone.display;
      state.contactStatus = "VALID";
    } else {
      return fail("save_facts", "invalid_phone", "Teléfono no válido");
    }
  }
  const patchService = (patch.primaryService || patch.service || "").trim();
  const problemService = patch.problem?.trim() ? detectServices(patch.problem)[0] || "" : "";
  const secondServicePending =
    state.facts?.pendingConfirmation === "SECOND_SERVICE_CHOICE" ||
    Boolean(String(state.facts?.pendingSecondService || "").trim());
  const tradeDiverges =
    Boolean(priorService) &&
    ((patchService && patchService !== priorService) ||
      (problemService && problemService !== priorService));
  // Never overwrite the active HS trade/problem while a second-service flow is open.
  if (
    state.activeLeadId &&
    !state.activeLeadId.startsWith("DRY-") &&
    !secondServicePending &&
    !tradeDiverges
  ) {
    syncServiceRequestFromState(state.activeLeadId, state, state.problem || "", conversationId);
  }
  touchConversation(conversationId, { state });
  bumpConversationStateVersion(conversationId);
  return ok("save_facts", {
    name: state.name,
    location: state.location,
    service: state.primaryService || state.service,
    phoneStatus: state.contactStatus,
    activeLeadId: state.activeLeadId || "",
  });
}

export async function toolUpsertRequest(
  conversationId: string,
  userText: string,
  utm?: Record<string, string>,
): Promise<ToolResultEnvelope> {
  const conv = getConversation(conversationId);
  if (!conv) return fail("upsert_request", "not_found", "Conversación no encontrada");
  let state = conv.state;
  const incomingSvc = detectServices(userText)[0] || "";
  const currentSvc = state.primaryService || state.service || "";
  const affirmsSecond = clientAffirmsSecondService(userText);
  // Explicit "por separado / registra electricidad" counts as confirmation — do not re-ask.
  if (
    affirmsSecond &&
    state.activeLeadId &&
    incomingSvc &&
    currentSvc &&
    incomingSvc !== currentSvc
  ) {
    state = {
      ...state,
      facts: {
        ...(state.facts || {}),
        pendingConfirmation: "SECOND_SERVICE_CHOICE",
        pendingSecondService: incomingSvc,
        parkedRequestId: state.activeLeadId,
        parkedService: currentSvc,
      },
    };
    touchConversation(conversationId, { state });
  }
  const pendingSecond =
    state.facts?.pendingConfirmation === "SECOND_SERVICE_CHOICE"
      ? String(state.facts?.pendingSecondService || incomingSvc || "").trim()
      : "";
  if (
    state.activeLeadId &&
    incomingSvc &&
    currentSvc &&
    incomingSvc !== currentSvc &&
    state.facts?.pendingConfirmation !== "SECOND_SERVICE_CHOICE"
  ) {
    return fail(
      "upsert_request",
      "second_service_requires_choice",
      "Hay una solicitud activa; confirma si continúas con ella o abres otra antes de cambiar el servicio",
    );
  }
  // Confirmed second service: park the first HS and create a new folio for the new trade.
  if (pendingSecond && state.activeLeadId) {
    const parkedId = state.activeLeadId;
    const parkedService = currentSvc;
    // Keep only the second-trade problem text — never carry the parked HS description.
    const secondProblem = userText.trim().slice(0, 500) || state.problem || "";
    state = {
      ...state,
      primaryService: pendingSecond,
      service: pendingSecond,
      problem: secondProblem,
      activeLeadId: "",
      appointmentId: "",
      preferredDate: "",
      preferredTime: "",
      pendingSlot: null,
      facts: {
        ...(state.facts || {}),
        parkedRequestId: parkedId,
        parkedService,
        pendingSecondService: pendingSecond,
        pendingConfirmation: "",
        lastActiveRequestId: parkedId,
      },
    };
    touchConversation(conversationId, { state });
  }
  const resolved = resolveTurnIntent(userText, state);
  const plan = buildTurnActionPlan(resolved, state);
  const auth = authorizeConversationAction("CREATE_REQUEST", {
    text: userText,
    state,
    conversationId,
    resolved,
    plan,
  });
  let authorization: ConversationActionAuthorization = auth;
  if (!auth.allowed) {
    // Soft path: ready facts + no active HS → allow create once (idempotent ensure).
    const hasService = Boolean(state.primaryService || state.service);
    const hasProblem = (state.problem || "").length >= 8;
    const ready =
      state.contactStatus === "VALID" &&
      Boolean(state.location?.trim()) &&
      (hasService || hasProblem);
    const openingSecond = Boolean(pendingSecond) && !state.activeLeadId;
    if (!ready || (state.activeLeadId && !openingSecond)) {
      return fail("upsert_request", auth.reason || "not_authorized", "No autorizado a crear solicitud en este turno");
    }
    authorization = {
      allowed: true,
      action: "CREATE_REQUEST",
      reason: openingSecond ? "tool_second_service_create" : "tool_ready_create",
      plan: auth.plan,
      resolved: auth.resolved,
    };
  }
  try {
    const ensured = await ensureActiveServiceRequest({
      conversationId,
      state,
      summary: [state.problem, state.service, state.location].filter(Boolean).join(". "),
      conversationLeadId: state.activeLeadId || "",
      utm,
      userText,
      authorization,
    });
    if (!ensured) return fail("upsert_request", "not_created", "No se pudo persistir la solicitud");
    state = markActiveRequest(state, ensured.publicId);
    if (pendingSecond) {
      state = {
        ...state,
        primaryService: pendingSecond,
        service: pendingSecond,
        facts: {
          ...(state.facts || {}),
          pendingSecondService: "",
          pendingConfirmation: "",
        },
      };
    }
    touchConversation(conversationId, { state, leadPublicId: ensured.publicId });
    bumpConversationStateVersion(conversationId);
    const card = buildRequestCard(state, ensured.publicId);
    return ok(
      "upsert_request",
      {
        publicId: ensured.publicId,
        created: ensured.created,
        updated: ensured.updated,
        announce: ensured.announce,
        requestCard: card,
        parkedRequestId: state.facts?.parkedRequestId || "",
      },
      { persistedIds: { requestId: ensured.publicId }, idempotentReplay: !ensured.created },
    );
  } catch (error) {
    return fail(
      "upsert_request",
      "persist_error",
      error instanceof Error ? error.message : "Error al persistir",
    );
  }
}

export async function toolCheckAvailability(
  conversationId: string,
  opts?: { date?: string; service?: string },
): Promise<ToolResultEnvelope> {
  const conv = getConversation(conversationId);
  if (!conv) return fail("check_availability", "not_found", "Conversación no encontrada");
  const service = opts?.service || conv.state.primaryService || conv.state.service || "plumbing";
  try {
    const result = checkAvailability({
      dateText: opts?.date || conv.state.preferredDate || "",
      logId: conversationId.slice(0, 8),
    });
    // Offer slots onto conversation state for UI chips (short write, no AI lock).
    if (result.slots?.length) {
      touchConversation(conversationId, {
        state: {
          ...conv.state,
          offeredSlots: result.slots.slice(0, 6).map((s) => ({
            date: s.date,
            time: s.time,
            label: s.label || `${s.date} ${s.time}`,
            slotId: `${s.date}T${s.time}`,
          })),
          awaitingSlotSelection: true,
          lastAvailabilityAt: new Date().toISOString(),
        },
      });
    }
    return ok("check_availability", {
      service,
      slots: result.slots || [],
      note: "La disponibilidad consultada no garantiza reserva; se revalida al reservar.",
    });
  } catch (error) {
    return fail(
      "check_availability",
      "availability_error",
      error instanceof Error ? error.message : "No pude consultar la agenda",
    );
  }
}

export async function toolBookAppointment(
  conversationId: string,
  args: { date: string; time: string; idempotencyKey?: string; userText?: string },
): Promise<ToolResultEnvelope> {
  const conv = getConversation(conversationId);
  if (!conv) return fail("book_appointment", "not_found", "Conversación no encontrada");
  if (!args.date || !args.time) return fail("book_appointment", "missing_slot", "Falta fecha u hora");
  const userText = String(args.userText || conv.state.facts?.lastUserText || "");
  // Already have a live visit: address/zone chatter must not open a second booking.
  const leadId = conv.state.activeLeadId || conv.leadPublicId || "";
  const existingId =
    (leadId ? getActiveAppointmentIdForLead(leadId) : "") || conv.state.appointmentId || "";
  const existing = existingId ? getAppointment(existingId) : null;
  if (existing && !/^(CANCELLED|COMPLETED)$/i.test(String(existing.status || ""))) {
    const when = `${existing.date} ${existing.startTime}`;
    const sameSlot = existing.date === args.date && existing.startTime === args.time;
    // Heal desynced conversation state (DB live visit but empty appointmentId / still awaiting).
    if (
      conv.state.appointmentId !== existingId ||
      conv.state.awaitingSlotSelection ||
      conv.state.preferredDate !== existing.date ||
      conv.state.preferredTime !== existing.startTime
    ) {
      touchConversation(conversationId, {
        state: {
          ...conv.state,
          appointmentId: existingId,
          preferredDate: existing.date,
          preferredTime: existing.startTime,
          awaitingSlotSelection: false,
          offeredSlots: [],
          pendingSlot: { date: existing.date, time: existing.startTime, label: when },
        },
      });
    }
    return ok("book_appointment", {
      alreadyScheduled: true,
      appointmentId: existingId,
      date: existing.date,
      time: existing.startTime,
      reply: sameSlot
        ? `Tu visita ya está confirmada para ${when}. No hace falta reservar de nuevo.`
        : `Ya tienes una visita confirmada para ${when}. Si quieres cambiarla, pide reprogramar; no creo otra reserva.`,
    });
  }
  const selection = clientSelectedOfferedSlot(conv.state, args.date, args.time, userText);
  if (!selection.ok) {
    return fail("book_appointment", selection.code, selection.message);
  }
  // Persist selection evidence for the underlying tool gate (never trust model booleans).
  const withSelection = {
    ...conv.state,
    facts: { ...(conv.state.facts || {}), selectedSlot: `${args.date}T${args.time}` },
  };
  touchConversation(conversationId, { state: withSelection });
  const toolResult = await executeConciergeTool(
    "create_appointment",
    {
      date: args.date,
      time: args.time,
      // Authorization is server-derived from offered slot + client selection evidence.
      customerConfirmed: true,
      conversation_id: conversationId,
      idempotency_key: args.idempotencyKey || `book:${conversationId}:${args.date}:${args.time}`,
    },
    {
      ...toolContext(conversationId, withSelection, withSelection.activeLeadId || conv.leadPublicId || ""),
      userText,
    },
  );
  touchConversation(conversationId, { state: toolResult.state, leadPublicId: toolResult.leadId || "" });
  const parsed = (toolResult.result || {}) as Record<string, unknown>;
  if (parsed.ok === false) {
    const reason = String(parsed.reason || parsed.error || "book_failed");
    // Race after offer: never claim success; refresh open slots for another choice.
    let refreshed: Awaited<ReturnType<typeof toolCheckAvailability>> | null = null;
    if (reason === "slot_taken" || reason === "slot_not_offered" || reason === "invalid_datetime") {
      refreshed = await toolCheckAvailability(conversationId);
    }
    const slots = (refreshed?.data?.slots as Array<{ date: string; time: string; label: string }>) || [];
    const lines = slots.slice(0, 4).map((s, i) => `${i + 1}) ${s.label || `${s.date} ${s.time}`}`);
    const msg =
      reason === "slot_taken"
        ? `Ese horario ya no está libre. Tus datos siguen guardados.${
            lines.length ? `\nOpciones actualizadas:\n${lines.join("\n")}\n¿Cuál te queda mejor?` : " ¿Reviso otros horarios?"
          }`
        : String(parsed.message || "No pude confirmar ese horario. ¿Probamos otra opción?");
    return fail("book_appointment", reason, msg, {
      slots,
      retainedLeadId: getConversation(conversationId)?.state.activeLeadId || "",
    });
  }
  // Booking consumes the offer — stale chips must not gate a later reschedule.
  // Force preferredDate/Time from the persisted appointment so requestCard.when matches DB.
  const booked = getConversation(conversationId);
  if (booked) {
    const apptId = String(parsed.appointmentId || parsed.id || booked.state.appointmentId || "");
    const appt = apptId ? getAppointment(apptId) : null;
    const date = appt?.date || args.date;
    const time = appt?.startTime || args.time;
    touchConversation(conversationId, {
      state: {
        ...booked.state,
        appointmentId: apptId || booked.state.appointmentId,
        preferredDate: date,
        preferredTime: time,
        pendingSlot: { date, time, label: `${date} ${time}` },
        offeredSlots: [],
        awaitingSlotSelection: false,
        lastAvailabilityAt: "",
      },
    });
  }
  bumpConversationStateVersion(conversationId);
  return ok(
    "book_appointment",
    parsed,
    { persistedIds: { appointmentId: String(parsed.appointmentId || parsed.id || toolResult.state.appointmentId || "") } },
  );
}

export async function toolReschedule(
  conversationId: string,
  args: { date: string; time: string; userText?: string },
): Promise<ToolResultEnvelope> {
  const conv = getConversation(conversationId);
  if (!conv) return fail("reschedule", "not_found", "Conversación no encontrada");
  const priorAppointmentId = conv.state.appointmentId || "";
  if (!priorAppointmentId) {
    return fail("reschedule", "no_appointment", "No hay cita activa para reprogramar");
  }
  const userText = String(args.userText || conv.state.facts?.lastUserText || "");
  if (!args.date || !args.time) {
    return fail("reschedule", "missing_slot", "Falta fecha u hora concreta para reprogramar");
  }
  const wantsReschedule =
    hasRescheduleSignal(userText) ||
    conv.state.facts?.pendingConfirmation === "RESCHEDULE" ||
    Boolean(conv.state.offeredSlots?.length && clientSelectedOfferedSlot(conv.state, args.date, args.time, userText).ok);
  if (!wantsReschedule) {
    return fail(
      "reschedule",
      "not_requested",
      "El cliente no pidió reprogramar en este contexto; no ejecuto el cambio",
    );
  }
  // Model args.date/time alone never authorize — require client clock/ordinal evidence.
  if (conv.state.offeredSlots?.length && conv.state.awaitingSlotSelection) {
    const selection = clientSelectedOfferedSlot(conv.state, args.date, args.time, userText);
    if (!selection.ok) return fail("reschedule", selection.code, selection.message);
  } else {
    const named = clientNamedRescheduleTarget(userText, args.date, args.time);
    if (!named.ok) return fail("reschedule", named.code, named.message);
  }
  const toolResult = await executeConciergeTool(
    "reschedule_appointment",
    { date: args.date, time: args.time, conversation_id: conversationId, customerConfirmed: true },
    { ...toolContext(conversationId, conv.state, conv.state.activeLeadId || ""), userText },
  );
  const parsed = (toolResult.result || {}) as Record<string, unknown>;
  if (parsed.ok === false) {
    // Keep prior appointment on failure — do not clear appointmentId from a failed attempt.
    const fresh = getConversation(conversationId);
    if (fresh && priorAppointmentId && !fresh.state.appointmentId) {
      touchConversation(conversationId, {
        state: { ...fresh.state, appointmentId: priorAppointmentId },
      });
    }
    const reason = String(parsed.reason || "reschedule_failed");
    let refreshed: Awaited<ReturnType<typeof toolCheckAvailability>> | null = null;
    if (reason === "slot_taken" || reason === "slot_not_offered" || reason === "invalid_datetime") {
      refreshed = await toolCheckAvailability(conversationId);
    }
    const slots = (refreshed?.data?.slots as Array<{ date: string; time: string; label: string }>) || [];
    const lines = slots.slice(0, 4).map((s, i) => `${i + 1}) ${s.label || `${s.date} ${s.time}`}`);
    const prior = getAppointment(priorAppointmentId);
    const priorLabel =
      prior?.date && prior?.startTime ? `${prior.date} ${prior.startTime}` : "la cita anterior";
    const msg =
      reason === "slot_taken"
        ? `Ese horario ya no está libre. Conservamos tu cita en ${priorLabel}.${
            lines.length ? `\nOpciones actualizadas:\n${lines.join("\n")}\n¿Cuál te queda mejor?` : " ¿Reviso otros horarios?"
          }`
        : String(parsed.message || "No se pudo reprogramar; la cita anterior se conserva");
    return fail("reschedule", reason, msg, {
      slots,
      retainedAppointmentId: priorAppointmentId,
      retainedDate: prior?.date || "",
      retainedTime: prior?.startTime || "",
    });
  }
  const apptId = String(parsed.appointmentId || toolResult.state.appointmentId || priorAppointmentId);
  const appt = apptId ? getAppointment(apptId) : null;
  const date = appt?.date || args.date;
  const time = appt?.startTime || args.time;
  touchConversation(conversationId, {
    state: {
      ...toolResult.state,
      appointmentId: apptId,
      preferredDate: date,
      preferredTime: time,
      pendingSlot: { date, time, label: `${date} ${time}` },
      offeredSlots: [],
      awaitingSlotSelection: false,
    },
    leadPublicId: toolResult.leadId || "",
  });
  bumpConversationStateVersion(conversationId);
  return ok("reschedule", parsed, {
    persistedIds: { appointmentId: apptId },
  });
}

export async function toolCancel(
  conversationId: string,
  scope: "request" | "appointment",
  confirm: boolean,
  opts?: { userText?: string; turnId?: string },
): Promise<ToolResultEnvelope> {
  const conv = getConversation(conversationId);
  if (!conv) return fail("cancel", "not_found", "Conversación no encontrada");
  const userText = String(opts?.userText || conv.state.facts?.lastUserText || "");
  const turnId = String(opts?.turnId || "");

  if (!confirm) {
    const targetId =
      scope === "appointment"
        ? conv.state.appointmentId || ""
        : conv.state.activeLeadId || conv.leadPublicId || "";
    if (!targetId || targetId.startsWith("DRY-")) {
      return fail("cancel", "no_target", scope === "appointment" ? "No hay cita activa" : "No hay solicitud activa");
    }
    const wantedAction = scope === "appointment" ? "CANCEL_APPOINTMENT" : "CANCEL_REQUEST";
    const existing = parsePendingCancelAuth(conv.state.facts?.pendingCancelAuth);
    const existingLive =
      existing &&
      !existing.consumedAt &&
      existing.conversationId === conversationId &&
      existing.action === wantedAction &&
      existing.targetId === targetId &&
      Date.parse(existing.expiresAt) >= Date.now();

    // Valid pending of same scope+target: first "sí" must execute — never re-prepare.
    if (existingLive && clientAffirmsCancellation(userText)) {
      return toolCancel(conversationId, scope, true, opts);
    }
    if (existingLive) {
      const what =
        wantedAction === "CANCEL_APPOINTMENT"
          ? "solo la cita (la solicitud queda abierta)"
          : `la solicitud ${targetId}`;
      return ok("cancel", {
        awaitingConfirmation: true,
        scope,
        targetId,
        reusedPending: true,
        reply: `¿Confirmas que cancelo ${what}? Responde "sí" para confirmar o "no" para dejarlo como está.`,
        preparedTurnId: existing.preparedTurnId,
        expiresAt: existing.expiresAt,
      });
    }

    const prepared = createPendingCancelAuth({
      action: wantedAction,
      targetId,
      conversationId,
      preparedTurnId: turnId || `prep:${Date.now()}`,
      stateVersion: getConversationStateVersion(conversationId),
    });
    touchConversation(conversationId, {
      state: {
        ...conv.state,
        facts: {
          ...(conv.state.facts || {}),
          pendingConfirmation: prepared.auth.action,
          pendingCancelAuth: serializePendingCancelAuth(prepared.auth),
          // Never store the plain token in state — only hash lives server-side.
        },
      },
    });
    bumpConversationStateVersion(conversationId);
    return ok("cancel", {
      awaitingConfirmation: true,
      scope,
      targetId,
      reply: prepared.clientPrompt,
      preparedTurnId: prepared.auth.preparedTurnId,
      expiresAt: prepared.auth.expiresAt,
    });
  }

  // Confirm path: require structured pending auth + client affirmation (not model boolean).
  if (clientDeniesCancellation(userText)) {
    const cleared = { ...(conv.state.facts || {}) };
    delete cleared.pendingCancelAuth;
    cleared.pendingConfirmation = "";
    touchConversation(conversationId, { state: { ...conv.state, facts: cleared } });
    return ok("cancel", {
      cancelled: false,
      denied: true,
      reply: buildPersistedCancelDenyReply(conversationId),
    });
  }
  const verified = verifyCancelConfirmation({
    conversationId,
    userText,
    state: conv.state,
    stateVersion: getConversationStateVersion(conversationId),
  });
  if (!verified.ok) {
    return fail("cancel", verified.code, verified.message);
  }
  // Same-turn prepare+confirm without client seeing prompt: preparedTurnId === current turnId
  if (turnId && verified.auth.preparedTurnId === turnId) {
    return fail(
      "cancel",
      "same_turn_prepare_confirm",
      "Debo presentar la confirmación al cliente en un turno anterior antes de ejecutarla",
    );
  }

  // Consume auth before mutating (single use)
  const consumed = {
    ...verified.auth,
    consumedAt: new Date().toISOString(),
  };
  touchConversation(conversationId, {
    state: {
      ...conv.state,
      facts: {
        ...(conv.state.facts || {}),
        pendingCancelAuth: serializePendingCancelAuth(consumed),
        pendingConfirmation: "",
      },
    },
  });

  if (verified.auth.action === "CANCEL_APPOINTMENT" || scope === "appointment") {
    const fresh = getConversation(conversationId) || conv;
    const toolResult = await executeConciergeTool(
      "cancel_appointment",
      { conversation_id: conversationId, confirm: true, customerConfirmed: true },
      { ...toolContext(conversationId, fresh.state, fresh.state.activeLeadId || ""), userText },
    );
    const clearedFacts = { ...(toolResult.state.facts || {}) };
    delete clearedFacts.pendingCancelAuth;
    clearedFacts.pendingConfirmation = "";
    touchConversation(conversationId, {
      state: { ...toolResult.state, facts: clearedFacts },
    });
    bumpConversationStateVersion(conversationId);
    const parsed = (toolResult.result || {}) as Record<string, unknown>;
    return parsed.ok === false
      ? fail("cancel", "cancel_appt_failed", String(parsed.message || "No se pudo cancelar la cita"))
      : ok("cancel", { ...parsed, scope: "appointment", targetId: verified.auth.targetId });
  }

  const requestId = verified.auth.targetId;
  const result = cancelServiceRequest({
    requestId,
    reason: "customer_chat",
    actor: "concierge-n8n",
    source: "CUSTOMER_AI",
    conversationId,
    notify: false,
  });
  if (!result.success && !result.alreadyCancelled) {
    return fail("cancel", result.errorCode || "cancel_failed", "No se pudo cancelar la solicitud");
  }
  const after = getConversation(conversationId) || conv;
  touchConversation(conversationId, {
    state: {
      ...after.state,
      activeLeadId: "",
      appointmentId: "",
      facts: {
        ...(after.state.facts || {}),
        pendingConfirmation: "",
        pendingCancelAuth: "",
        lastCancelledRequestId: requestId,
      },
    },
    leadPublicId: "",
  });
  bumpConversationStateVersion(conversationId);
  return ok("cancel", { publicId: requestId, scope: "request", alreadyCancelled: result.alreadyCancelled });
}

export function toolBusinessContact(): ToolResultEnvelope {
  const reply = formatBusinessContactReply();
  const ch = getBusinessContactChannels();
  return ok("business_contact", {
    reply: reply.reply,
    anyVerified: ch.anyVerified,
    phoneConfigured: Boolean(ch.phone),
    whatsappConfigured: Boolean(ch.whatsappDisplay),
    phoneHref: ch.phoneHref,
    whatsappUrl: ch.whatsappUrl,
  });
}

export function toolHumanHandoff(conversationId: string): ToolResultEnvelope {
  const conv = getConversation(conversationId);
  if (!conv) return fail("human_handoff", "not_found", "Conversación no encontrada");
  touchConversation(conversationId, {
    state: {
      ...conv.state,
      humanHandoffRequested: true,
      humanRequested: true,
      needsReview: true,
    },
  });
  return ok("human_handoff", {
    reply: "Dejo tu caso marcado para atención humana. Seguimos con lo que ya tenemos registrado; un asesor lo revisa.",
  });
}

export function toolListServices(): ToolResultEnvelope {
  return ok("list_services", {
    services: ["plumbing", "electrical", "ac", "painting", "locksmith"],
    note: "Requisitos exactos dependen del playbook del servicio.",
  });
}

/**
 * Reconcile a request after lost response — only for IDs authorized to this conversation.
 * Unauthorized / unknown → same opaque denial (no existence leak).
 */
export function toolReconcileRequest(conversationId: string, publicId: string): ToolResultEnvelope {
  const opaque = fail("reconcile", "not_authorized", "No hay información disponible para ese identificador");
  if (!conversationId || !publicId || publicId.startsWith("DRY-")) return opaque;
  const conv = getConversation(conversationId);
  if (!conv) return opaque;
  const row = getHomesteadDb()
    .prepare(
      `SELECT public_id, status, phone, service, COALESCE(conversation_id,'') AS conversation_id
       FROM service_requests WHERE public_id = ?`,
    )
    .get(publicId) as
    | { public_id: string; status: string; phone: string; service: string; conversation_id: string }
    | undefined;
  if (!row) return opaque;
  if (!requestVisibleToConversation(conversationId, publicId, conv.state, row.conversation_id)) {
    return opaque;
  }
  return ok("reconcile", {
    publicId: row.public_id,
    status: row.status,
    service: row.service,
    phoneMasked: row.phone ? `***${row.phone.slice(-4)}` : "",
  });
}

/**
 * n8n calls this AFTER interpret to learn the next allowed step.
 * Does not run the full local coordinator — only classifies the branch.
 */
export function toolRouteDecision(conversationId: string, text: string): ToolResultEnvelope {
  const conv = getConversation(conversationId);
  if (!conv) return fail("route_decision", "not_found", "Conversación no encontrada");
  // Compare against pre-extraction service so a new service mention cannot silently overwrite.
  const priorService = conv.state.primaryService || conv.state.service || "";
  const incomingService = detectServices(text)[0] || "";
  const secondService =
    Boolean(conv.state.activeLeadId) &&
    Boolean(incomingService) &&
    Boolean(priorService) &&
    incomingService !== priorService &&
    conv.state.facts?.pendingConfirmation !== "SECOND_SERVICE_CHOICE";
  const secondServiceAffirmed = secondService && clientAffirmsSecondService(text);

  const priorState: ConversationState = {
    ...conv.state,
    facts: { ...(conv.state.facts || {}) },
  };
  let state = applyPackedExtraction(conv.state, text);
  if (secondService) {
    // Keep the first request's service while we ask how to continue
    // (or park immediately when the client already affirmed a separate request).
    state = {
      ...state,
      primaryService: priorService,
      service: priorService,
      facts: {
        ...(state.facts || {}),
        pendingSecondService: incomingService,
        ...(secondServiceAffirmed
          ? {
              pendingConfirmation: "SECOND_SERVICE_CHOICE",
              parkedRequestId: conv.state.activeLeadId || "",
              parkedService: priorService,
            }
          : {}),
      },
    };
  }
  const turnAck = detectNewFactsForAck(priorState, state, text);
  touchConversation(conversationId, { state });
  const intent = classifyActionableServiceIntent(text, state);
  const pending = state.facts?.pendingConfirmation || "";
  // Note: JS \b is ASCII-only — "sí" (í) must not rely on \b after the accented letter.
  const affirms =
    /^(s[ií]|ok|okay|dale|confirmo|afirmativo|de acuerdo|procede)([\s!.?]*)$/i.test(text.trim()) ||
    /\b(s[ií],?\s*(confirm|cancel|procede|dale|ok))\b/i.test(text.trim()) ||
    /\b(confirm[oa]|confirmo)\b/i.test(text.trim());
  // Accent-fold: manana / mañana / pasado manana all qualify as scheduling intent.
  const wantsSlots = /\b(horario|disponib|cita|agendar|ma[nñ]ana|pasado\s+ma[nñ]ana|a\s+las\s+\d)/i.test(
    text,
  );
  // Ordinal may appear mid-sentence ("me sirve el primero", "el de las 2").
  const ordinal =
    state.offeredSlots?.length &&
    (/\b(el\s+)?(primero|1ro|1º|uno)\b/i.test(text) ||
      /\b(el\s+)?(segundo|2do|2º|dos)\b/i.test(text) ||
      /\b(el\s+)?(tercero|3ro|3º|tres)\b/i.test(text) ||
      /\b(el\s+)?(cuarto|4to|4º|cuatro)\b/i.test(text) ||
      /\b(opci[oó]n|horario)\s*(1|2|3|4)\b/i.test(text));
  let slotPick = text.match(/\b(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})\b/);
  // Bare HH:MM only when no a.m./p.m. follows (otherwise 12:00 a. m. ≠ 12:00).
  if (!slotPick && state.offeredSlots?.length && !/(\d{1,2}:\d{2})\s*[ap]\.?\s*m\.?/i.test(text)) {
    const hmOnly = text.match(/\b(\d{1,2}:\d{2})\b/);
    if (hmOnly) {
      const padded = (() => {
        const [hh, mm] = hmOnly[1].split(":");
        return `${hh.padStart(2, "0")}:${mm}`;
      })();
      const offered = state.offeredSlots.find((s) => s.time === padded);
      if (offered?.date && offered?.time) {
        slotPick = [offered.date + " " + offered.time, offered.date, offered.time] as unknown as RegExpMatchArray;
      }
    }
  }
  if (!slotPick && ordinal && state.offeredSlots?.length) {
    const idx = /\b(el\s+)?(segundo|2do|2º|dos)\b/i.test(text) || /\b(opci[oó]n|horario)\s*2\b/i.test(text)
      ? 1
      : /\b(el\s+)?(tercero|3ro|3º|tres)\b/i.test(text) || /\b(opci[oó]n|horario)\s*3\b/i.test(text)
        ? 2
        : /\b(el\s+)?(cuarto|4to|4º|cuatro)\b/i.test(text) || /\b(opci[oó]n|horario)\s*4\b/i.test(text)
          ? 3
          : 0;
    const chosen = state.offeredSlots[Math.min(idx, state.offeredSlots.length - 1)];
    if (chosen?.date && chosen?.time) {
      slotPick = [chosen.date + " " + chosen.time, chosen.date, chosen.time] as unknown as RegExpMatchArray;
    }
  }
  // Chip copy "Me sirve 12:00 p. m." / "el de las 2" / a.m.–p.m. (America/Panama labels)
  if (!slotPick && state.offeredSlots?.length) {
    const normalizeMeridiem = (raw: string) =>
      raw
        .toLowerCase()
        .replace(/\s+/g, "")
        .replace(/\./g, "");
    const clockInText = text.match(/(\d{1,2}):(\d{2})\s*([ap])\.?\s*m\.?/i);
    if (clockInText) {
      const hour12 = Number(clockInText[1]);
      const mm = clockInText[2].padStart(2, "0");
      const isPm = normalizeMeridiem(clockInText[3] + "m").startsWith("p");
      let h24 = hour12 % 12;
      if (isPm) h24 += 12;
      if (!isPm && hour12 === 12) h24 = 0;
      const want = `${String(h24).padStart(2, "0")}:${mm}`;
      const chosen =
        state.offeredSlots.find((s) => s.time === want) ||
        state.offeredSlots.find((s) => {
          const m = (s.label || "").match(/(\d{1,2}):(\d{2})\s*([ap])\.?\s*m\.?/i);
          if (!m) return false;
          const labPm = normalizeMeridiem(m[3] + "m").startsWith("p");
          return Number(m[1]) === hour12 && m[2] === mm && labPm === isPm;
        });
      if (chosen?.date && chosen?.time) {
        slotPick = [chosen.date + " " + chosen.time, chosen.date, chosen.time] as unknown as RegExpMatchArray;
      }
    } else {
      const hm = text.match(/\b(?:a\s+las\s+|las\s+|me\s+sirve\s+)?(\d{1,2})(?::(\d{2}))?\b/i);
      if (hm) {
        const hour12 = Number(hm[1]);
        const mm = (hm[2] || "00").padStart(2, "0");
        const candidates = [
          `${String(hour12).padStart(2, "0")}:${mm}`,
          `${String(hour12 % 12).padStart(2, "0")}:${mm}`,
          `${String((hour12 % 12) + 12).padStart(2, "0")}:${mm}`,
          hour12 === 12 ? `00:${mm}` : "",
        ].filter(Boolean);
        const chosen = state.offeredSlots.find((s) => candidates.includes(s.time));
        if (chosen?.date && chosen?.time) {
          slotPick = [chosen.date + " " + chosen.time, chosen.date, chosen.time] as unknown as RegExpMatchArray;
        }
      }
    }
  }
  const cancelAll = /\b(cancel\w*|anul\w*)\s+(todas|todo|todos)\b/i.test(text);
  const lockout = detectLockoutIntent(text) || state.facts?.serviceIntent === "lockout";
  const digitalLock = detectDigitalLockPurchaseIntent(text);

  let nextAction:
    | "BUSINESS_CONTACT"
    | "CANCEL_CONFIRM"
    | "CANCEL_ASK"
    | "CANCEL_ALL_ASK"
    | "CANCEL_ALL_CONFIRM"
    | "SECOND_SERVICE_ASK"
    | "BOOK"
    | "RESCHEDULE"
    | "UPSERT_AND_CONTINUE"
    | "CHECK_AVAILABILITY"
    | "HUMAN"
    | "ASK_MISSING"
    | "GREET"
    | "DIGITAL_LOCK"
    | "LOCKOUT" = "ASK_MISSING";

  const greetingOnly =
    /^(hola|buenas|buenos\s+d[ií]as|buenas\s+tardes|buenas\s+noches|hey|saludos)([\s!.?]*)$/i.test(
      text.trim(),
    ) &&
    !intent.createServiceRequest &&
    !state.problem &&
    !state.activeLeadId;

  // Spanish conjugations only — do not match bare English/name token "Cancel".
  const cancelVerb =
    /\b(cancelar|cancela|cancelo|cancele|cancelamos|cancelen|cancelando|anular|anula|anulo|anule|anulamos|anulando)\b/i.test(
      text,
    );
  const cancelApptIntent =
    cancelVerb &&
    /\b(cita|visita|horario)\b/i.test(text) &&
    !/\b(solicitud|pedido)\b/i.test(text);
  const cancelRequestIntent =
    (cancelVerb && /\b(solicitud|pedido|todo)\b/i.test(text)) ||
    (cancelVerb && !cancelApptIntent && !/\b(soy|me llamo|mi nombre)\b/i.test(text));

  if (isBusinessContactQuestion(text)) nextAction = "BUSINESS_CONTACT";
  else if (pending === "CANCEL_ALL" && affirms) nextAction = "CANCEL_ALL_CONFIRM";
  else if (
    (pending === "CANCEL_REQUEST" || pending === "CANCEL_APPOINTMENT") &&
    (affirms || /\bconfirm/i.test(text))
  )
    nextAction = "CANCEL_CONFIRM";
  else if (pending && affirms) nextAction = "CANCEL_CONFIRM";
  else if (cancelAll) nextAction = "CANCEL_ALL_ASK";
  else if (cancelApptIntent || cancelRequestIntent) nextAction = "CANCEL_ASK";
  else if (/\b(reprogram\w*|cambiar\s+(la\s+)?(cita|hora|fecha))\b/i.test(text)) nextAction = "RESCHEDULE";
  else if (secondServiceAffirmed) nextAction = "UPSERT_AND_CONTINUE";
  else if (secondService) nextAction = "SECOND_SERVICE_ASK";
  else if (digitalLock) nextAction = "DIGITAL_LOCK";
  else if (lockout) nextAction = "LOCKOUT";
  else if (slotPick && state.offeredSlots?.length) nextAction = "BOOK";
  else if (wantsSlots && state.contactStatus === "VALID") nextAction = "CHECK_AVAILABILITY";
  else if (/\b(humano|asesor|persona)\b/i.test(text)) nextAction = "HUMAN";
  else if (greetingOnly) nextAction = "GREET";
  else if (intent.createServiceRequest || state.activeLeadId || state.contactStatus === "VALID")
    nextAction = "UPSERT_AND_CONTINUE";

  // Contact/location only gate create/upsert — not open conversation.
  const actionableNeed = Boolean(
    state.activeLeadId ||
      state.problem?.trim() ||
      (state.primaryService || state.service) ||
      intent.createServiceRequest,
  );
  const missing: string[] = [];
  if (actionableNeed && state.contactStatus !== "VALID") missing.push("phone");
  if (actionableNeed && !state.location?.trim()) missing.push("location");
  if (!actionableNeed && !greetingOnly && nextAction === "UPSERT_AND_CONTINUE") {
    nextAction = "ASK_MISSING";
  }

  // Do not force upsert while required fields are still missing (unless HS already exists).
  if (nextAction === "UPSERT_AND_CONTINUE" && missing.length && !state.activeLeadId) {
    nextAction = "ASK_MISSING";
  }

  const cancelScope =
    pending === "CANCEL_APPOINTMENT" || cancelApptIntent
      ? "appointment"
      : pending === "CANCEL_REQUEST" || cancelRequestIntent
        ? "request"
        : state.appointmentId && cancelApptIntent
          ? "appointment"
          : "request";

  // Persist conversational markers (phone deferral, last text) without gating conversation.
  // Prefer this route's ack; if empty (interpret already applied facts), keep prior turnAckFacts.
  const ackMerged =
    turnAck.length > 0
      ? turnAck.join("|")
      : String(conv.state.facts?.turnAckFacts || state.facts?.turnAckFacts || "");
  const routeFacts: Record<string, string> = {
    ...(state.facts || {}),
    lastUserText: text.slice(0, 500),
    turnAckFacts: ackMerged.slice(0, 240),
  };
  if (detectPhoneDeferral(text)) routeFacts.contactDeferred = "1";
  if (/\blavamanos|fregador|fregad/i.test(text)) {
    routeFacts.problemLocation = /debajo|bajo/i.test(text) ? "debajo del lavamanos" : "lavamanos";
  }
  state = { ...state, facts: routeFacts };
  touchConversation(conversationId, { state });

  return ok("route_decision", {
    nextAction,
    missing,
    pendingConfirmation: pending,
    activeLeadId: state.activeLeadId || "",
    appointmentId: state.appointmentId || "",
    offeredSlotCount: state.offeredSlots?.length || 0,
    lockout,
    digitalLock,
    createServiceRequest: intent.createServiceRequest,
    primaryIntent: intent.primaryIntent,
    contactDeferred: routeFacts.contactDeferred === "1",
    cancelScope,
    context: buildStructuredContext(state, text) as unknown as Record<string, unknown>,
    modelCalled: false,
    // Hint for n8n book node
    bookHint: (() => {
      if (!slotPick) return null;
      const g1 = String(slotPick[1] || "");
      const g2 = String(slotPick[2] || "");
      let date = "";
      let time = "";
      if (/^\d{4}-\d{2}-\d{2}$/.test(g1) && /^\d{1,2}:\d{2}$/.test(g2)) {
        date = g1;
        time = g2;
      } else if (/^\d{1,2}:\d{2}$/.test(g1)) {
        time = g1;
        date = state.offeredSlots?.find((s) => s.time === time || s.time.endsWith(time.slice(-5)))?.date ||
          state.offeredSlots?.[0]?.date ||
          "";
      } else {
        date = g1;
        time = g2;
      }
      if (/^\d{1,2}:\d{2}$/.test(time)) {
        const [hh, mm] = time.split(":");
        time = `${hh.padStart(2, "0")}:${mm}`;
      }
      // Prefer an exact offered slot when time matches.
      const offered = state.offeredSlots?.find((s) => s.time === time);
      if (offered?.date) date = offered.date;
      if (!date || !time) return null;
      return { date, time };
    })(),
  });
}

export function toolSecondServiceAsk(conversationId: string, text: string): ToolResultEnvelope {
  const conv = getConversation(conversationId);
  if (!conv) return fail("second_service", "not_found", "Conversación no encontrada");
  const incoming = detectServices(text)[0] || "";
  const current = conv.state.primaryService || conv.state.service || "";
  const parked = conv.state.activeLeadId || "";
  // Client already said "por separado / registra …" — park and let upsert create without re-asking.
  if (clientAffirmsSecondService(text) && incoming && parked) {
    touchConversation(conversationId, {
      state: {
        ...conv.state,
        facts: {
          ...(conv.state.facts || {}),
          parkedRequestId: parked,
          parkedService: current,
          pendingSecondService: incoming,
          pendingConfirmation: "SECOND_SERVICE_CHOICE",
        },
      },
    });
    return ok("second_service", {
      reply: "",
      affirmed: true,
      skipAsk: true,
      parkedRequestId: parked,
      pendingService: incoming,
      nextAction: "UPSERT_AND_CONTINUE",
    });
  }
  touchConversation(conversationId, {
    state: {
      ...conv.state,
      facts: {
        ...(conv.state.facts || {}),
        parkedRequestId: parked,
        parkedService: current,
        pendingSecondService: incoming,
        pendingConfirmation: "SECOND_SERVICE_CHOICE",
      },
    },
  });
  const playbookNew = getPlaybook(incoming);
  const playbookOld = getPlaybook(current);
  return ok("second_service", {
    reply: `Ya tienes una solicitud activa de ${playbookOld.label || current || "servicio"} (${parked || "sin folio"}). ¿Quieres (1) seguir con esa, o (2) abrir otra de ${playbookNew.label || incoming}? No reemplazo la primera sin que lo confirmes.`,
    parkedRequestId: parked,
    pendingService: incoming,
  });
}

export function toolCancelAllAsk(conversationId: string): ToolResultEnvelope {
  const conv = getConversation(conversationId);
  if (!conv) return fail("cancel_all", "not_found", "Conversación no encontrada");
  if (conv.state.contactStatus !== "VALID" || !conv.state.phone) {
    return fail("cancel_all", "unauthorized", "Necesito un teléfono verificado en esta conversación para listar solicitudes");
  }
  const phone = classifyPhone(conv.state.phone);
  const digits = phone.national || phone.digits || "";
  const rows = getHomesteadDb()
    .prepare(
      `SELECT public_id, service, status, phone FROM service_requests
       WHERE status NOT IN ('CANCELLED','COMPLETED')
       ORDER BY created_at DESC LIMIT 20`,
    )
    .all() as Array<{ public_id: string; service: string; status: string; phone: string }>;
  const authorized = rows.filter((r) => {
    const p = classifyPhone(r.phone);
    return p.national === digits || p.e164 === phone.e164;
  });
  if (!authorized.length) {
    return ok("cancel_all", {
      reply: "No encuentro solicitudes abiertas autorizadas para este teléfono.",
      items: [],
    });
  }
  touchConversation(conversationId, {
    state: {
      ...conv.state,
      facts: {
        ...(conv.state.facts || {}),
        pendingConfirmation: "CANCEL_ALL",
        cancelAllIds: authorized.map((r) => r.public_id).join(","),
      },
    },
  });
  const list = authorized.map((r) => `• ${r.public_id} (${r.service}, ${r.status})`).join("\n");
  return ok("cancel_all", {
    reply: `Estas son las solicitudes abiertas autorizadas para tu número:\n${list}\n¿Confirmas cancelar TODAS estas? Responde sí para proceder.`,
    items: authorized.map((r) => ({ publicId: r.public_id, service: r.service, status: r.status })),
  });
}

export function toolCancelAllConfirm(conversationId: string): ToolResultEnvelope {
  const conv = getConversation(conversationId);
  if (!conv) return fail("cancel_all_confirm", "not_found", "Conversación no encontrada");
  if (conv.state.facts?.pendingConfirmation !== "CANCEL_ALL") {
    return fail("cancel_all_confirm", "no_pending", "No hay confirmación de cancelar todas pendiente");
  }
  const ids = String(conv.state.facts.cancelAllIds || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const results: Array<{ publicId: string; ok: boolean; code?: string }> = [];
  for (const id of ids) {
    const row = getRequestByPublicId(id);
    if (!row) {
      results.push({ publicId: id, ok: false, code: "NOT_FOUND" });
      continue;
    }
    const r = cancelServiceRequest({
      requestId: id,
      actor: "concierge-n8n",
      source: "CUSTOMER_AI",
      conversationId,
      reason: "customer_cancel_all",
      notify: false,
      idempotencyKey: `service_request.cancelled:${id}:cancel_all`,
    });
    results.push({ publicId: id, ok: r.success || r.alreadyCancelled, code: r.errorCode });
  }
  touchConversation(conversationId, {
    state: {
      ...conv.state,
      activeLeadId: "",
      appointmentId: "",
      facts: { ...(conv.state.facts || {}), pendingConfirmation: "", cancelAllIds: "" },
    },
    leadPublicId: "",
  });
  bumpConversationStateVersion(conversationId);
  const lines = results.map((r) => `${r.publicId}: ${r.ok ? "cancelada" : `falló (${r.code || "error"})`}`);
  return ok("cancel_all_confirm", {
    reply: `Resultado de cancelación:\n${lines.join("\n")}`,
    results,
  });
}

/** Compose UI reply + persist turn DONE. Called by n8n at end of coordination. */
export function toolFinalizeTurn(body: {
  conversationId: string;
  turnId: string;
  reply: string;
  n8nExecutionId?: string;
  kind?: string;
}): ToolResultEnvelope {
  const { conversationId, turnId } = body;
  const reply = String(body.reply || "").trim();
  if (!reply) return fail("finalize_turn", "empty_reply", "Respuesta vacía");
  const turn = getTurn(turnId);
  if (!turn || turn.conversationId !== conversationId) {
    return fail("finalize_turn", "turn_mismatch", "Turno no pertenece a la conversación");
  }
  if (!shouldAcceptTurnResult(turnId)) {
    updateTurn(turnId, { status: "SUPERSEDED", completed: true });
    return fail("finalize_turn", "superseded", "Resultado atrasado; no sobrescribe estado reciente");
  }
  addMessage(conversationId, "assistant", reply);
  const conv = getConversation(conversationId);
  const session = conv ? buildSessionSnapshot(conv.state, Date.now(), conv.state.activeLeadId || "") : null;
  const payload: TurnReplyPayload = {
    ok: true,
    reply,
    turnId,
    status: "DONE",
    leadId: session?.leadBanner || conv?.state.activeLeadId || null,
    requestCard: (session?.requestCard as Record<string, unknown> | null) || null,
    chips: session?.chips || [],
    historicalChips: session?.historicalChips || [],
    awaitingSlotSelection: session?.awaitingSlotSelection || false,
    bookingPending: session?.bookingPending || false,
    slotGroups: session?.slotGroups || [],
    serviceContext: session?.serviceContext || null,
    showResumeBooking: session?.showResumeBooking || false,
    showPhotoCta: session?.showPhotoCta || false,
    photosRemaining: session?.photosRemaining ?? 4,
    contactUrl: "/contact",
    whatsappUrl: null,
    ended: false,
    requiresHuman: Boolean(conv?.state.humanHandoffRequested),
    dryLead: isConciergeDryRun(),
    engine: "n8n",
    nextAction: body.kind || "",
  };
  updateTurn(turnId, {
    status: "DONE",
    replyJson: JSON.stringify({
      ...payload,
      n8nExecutionId: body.n8nExecutionId || "",
      correlation: {
        conversationId,
        turnId,
        folio: conv?.state.activeLeadId || "",
        n8nExecutionId: body.n8nExecutionId || "",
      },
    }),
    completed: true,
  });
  bumpConversationStateVersion(conversationId);
  return ok("finalize_turn", {
    turnId,
    status: "DONE",
    folio: conv?.state.activeLeadId || "",
    n8nExecutionId: body.n8nExecutionId || "",
    payload,
  });
}

/**
 * Build the customer-facing ask. Missing phone/location still blocks upsert/book
 * elsewhere; this composer must still acknowledge new facts and converse.
 */
export function toolComposeAsk(
  conversationId: string,
  kind: string,
  toolData?: Record<string, unknown>,
  lastUserText?: string,
): ToolResultEnvelope {
  const conv = getConversation(conversationId);
  if (!conv) return fail("compose_ask", "not_found", "Conversación no encontrada");
  const text = (lastUserText || conv.state.facts?.lastUserText || "").trim();
  // interpret/route already applied extraction and stored turnAckFacts.
  let state = conv.state;
  if (text && detectPhoneDeferral(text) && state.facts?.contactDeferred !== "1") {
    state = {
      ...state,
      facts: { ...(state.facts || {}), contactDeferred: "1", lastUserText: text.slice(0, 500) },
    };
  }

  if (kind === "slots") {
    const slots =
      (toolData?.slots as Array<{ label?: string; date: string; time: string }>) || state.offeredSlots || [];
    const lines = slots.slice(0, 4).map((s, i) => `${i + 1}) ${s.label || `${s.date} ${s.time}`}`);
    const reply = lines.length
      ? `Estos horarios están libres ahora (se revalidan al reservar):\n${lines.join("\n")}\n¿Cuál te queda mejor?`
      : "No veo horarios libres en el rango cercano. ¿Prefieres que el equipo te contacte?";
    return ok("compose_ask", {
      reply,
      missing: buildStructuredContext(state, text).datosFaltantes,
      folio: state.activeLeadId || "",
      usedModel: false,
      branch: "slots",
    });
  }

  const playbook = getPlaybook(state.primaryService || state.service);
  const folio = String(toolData?.publicId || state.activeLeadId || "");
  const intro = kind === "folio_continue" && folio ? requestFolioIntro(folio, playbook.label || "") : "";
  const composed = composeConversationalAsk({
    state,
    kind: kind || "missing",
    lastUserText: text,
    folioIntroLine: intro,
  });
  const patched = conversationalAskStatePatch(state, composed, text);
  touchConversation(conversationId, { state: patched });
  bumpConversationStateVersion(conversationId);

  try {
    maybeLogContactBeforeNeed({
      branch: composed.branch,
      conversationId,
      lastUserText: text,
      hasNeed: hasActionableNeed(patched),
    });
  } catch {
    /* supervised logging must never break compose */
  }

  return ok("compose_ask", {
    reply: composed.reply,
    missing: composed.missing,
    folio: patched.activeLeadId || "",
    nextQuestion: composed.nextQuestion,
    acknowledged: composed.acknowledged,
    contactDeferred: composed.contactDeferred,
    usedModel: composed.usedModel,
    branch: composed.branch,
    context: buildStructuredContext(patched, text) as unknown as Record<string, unknown>,
    modelCalled: false,
  });
}

export type BusinessToolName =
  | "get_context"
  | "interpret"
  | "save_facts"
  | "upsert_request"
  | "check_availability"
  | "book_appointment"
  | "reschedule"
  | "cancel"
  | "business_contact"
  | "human_handoff"
  | "list_services"
  | "reconcile_request"
  | "route_decision"
  | "second_service"
  | "cancel_all_ask"
  | "cancel_all_confirm"
  | "finalize_turn"
  | "compose_ask"
  | "agent_turn";

export async function dispatchBusinessTool(
  tool: BusinessToolName,
  body: Record<string, unknown>,
): Promise<ToolResultEnvelope> {
  const conversationId = String(body.conversationId || "");
  switch (tool) {
    case "get_context":
      return toolGetContext(conversationId);
    case "interpret":
      return toolInterpret(conversationId, String(body.text || ""));
    case "save_facts":
      return toolSaveFacts(conversationId, body.patch as never);
    case "upsert_request":
      return toolUpsertRequest(conversationId, String(body.text || "continuar"), body.utm as never);
    case "check_availability":
      return toolCheckAvailability(conversationId, body as never);
    case "book_appointment":
      return toolBookAppointment(conversationId, {
        date: String(body.date || ""),
        time: String(body.time || ""),
        idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
        userText: String(body.text || body.userText || ""),
      });
    case "reschedule":
      return toolReschedule(conversationId, {
        date: String(body.date || ""),
        time: String(body.time || ""),
        userText: String(body.text || body.userText || ""),
      });
    case "cancel":
      return toolCancel(
        conversationId,
        body.scope === "appointment" ? "appointment" : "request",
        Boolean(body.confirm),
        { userText: String(body.text || body.userText || ""), turnId: String(body.turnId || "") },
      );
    case "business_contact":
      return toolBusinessContact();
    case "human_handoff":
      return toolHumanHandoff(conversationId);
    case "list_services":
      return toolListServices();
    case "reconcile_request":
      return toolReconcileRequest(conversationId, String(body.publicId || ""));
    case "route_decision":
      return toolRouteDecision(conversationId, String(body.text || ""));
    case "second_service":
      return toolSecondServiceAsk(conversationId, String(body.text || ""));
    case "cancel_all_ask":
      return toolCancelAllAsk(conversationId);
    case "cancel_all_confirm":
      return toolCancelAllConfirm(conversationId);
    case "finalize_turn":
      return toolFinalizeTurn({
        conversationId,
        turnId: String(body.turnId || ""),
        reply: String(body.reply || ""),
        n8nExecutionId: String(body.n8nExecutionId || ""),
        kind: String(body.kind || ""),
      });
    case "compose_ask":
      return toolComposeAsk(
        conversationId,
        String(body.kind || "ask"),
        body.toolData as Record<string, unknown> | undefined,
        String(body.text || body.lastUserText || ""),
      );
    case "agent_turn": {
      const { runConciergeAgentTurn } = await import("@/lib/concierge/agent-turn");
      const turnId = String(body.turnId || "");
      const text = String(body.text || "");
      const result = await runConciergeAgentTurn({
        conversationId,
        turnId,
        userText: text,
        utm: body.utm as Record<string, string> | undefined,
        n8nExecutionId: String(body.n8nExecutionId || body.executionId || ""),
      });
      return {
        ok: Boolean(result.ok),
        tool: "agent_turn",
        code: result.ok ? "ok" : result.error || "agent_failed",
        message: result.ok ? "" : result.reply,
        data: result as unknown as Record<string, unknown>,
      };
    }
    default:
      return fail(String(tool), "unknown_tool", "Herramienta no permitida");
  }
}
