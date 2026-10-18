/**
 * Request-first lifecycle: one logical HS-* per active service conversation.
 * HS is created on valid service intent — not gated on appointment or full contact.
 */
import { classifyPhone, maskPhone } from "@/lib/phone";
import { logInfo } from "@/lib/log";
import { conciergeKnowledge } from "@/lib/concierge-knowledge";
import { dispatchServiceRequest, persistServiceRequest } from "@/lib/service-request-service";
import { isConciergeDryRun } from "@/lib/concierge-flags";
import type { ConversationState } from "@/lib/concierge-store";
import { recordFunnelEvent } from "@/lib/concierge-intelligence";
import { getPlaybook, playbookById } from "@/lib/concierge/service-playbooks";
import { detectServices, formatRequestBrief } from "@/lib/concierge/playbook-engine";
import { conciergePhotoBuffers, copyConciergePhotosToRequest } from "@/lib/concierge/photo-link";
import { getHomesteadDb, getRequestByPublicId } from "@/lib/service-requests";
import { getAppointment, getActiveAppointmentIdForLead, ingestCanonicalLead, saveLeadPreference } from "@/lib/revenue-store";
import { isTestHandoff, shouldCreateCanonicalLead } from "@/lib/concierge-handoff";
import { parseUtmRecord } from "@/lib/campaign-attribution";
import {
  classifyActionableServiceIntent,
  isNonDemandTurn,
} from "@/lib/concierge/actionable-intent";
import { isSlotConfirmed } from "@/lib/concierge/canonical-state";
import { classifyExistingRequestOperation, serviceAfterNewRequestOperator } from "@/lib/concierge/existing-request-operation";
import {
  hasActiveBookedAppointment,
  rehydrateRequestFromAppointment,
  resolveAuthoritativeRequestId,
} from "@/lib/concierge/appointment-reprogram";
import {
  buildTurnActionPlan,
  logTurnLedger,
  resolveTurnIntent,
  type ConversationActionAuthorization,
} from "@/lib/concierge/conversation-action-gate";

export type EnsureRequestResult = {
  publicId: string;
  created: boolean;
  updated: boolean;
  announce: boolean;
};

const GENERIC_NAMES = /^(cliente(\s+web)?|usuario|test|prueba)$/i;

/**
 * Valid *actionable* service intent — enough to open an operational HS.
 * A detected trade word or a long utterance is not sufficient.
 * Catalog / capability / coverage / price-exploration questions must not create HS.
 */
export function hasValidServiceIntent(state: ConversationState, userText = ""): boolean {
  const text = userText.trim();
  if (stateCarriesActionableService(state)) {
    if (!text) return true;
    const decision = classifyActionableServiceIntent(text, state);
    // Price/catalog questions stay informational; scheduling/acks continue the pending HS.
    if (
      decision.informationalOnly &&
      !isSchedulingProgressText(text) &&
      !isNonDemandTurn(text) &&
      !isSlotConfirmed(state) &&
      !state.bookingIntent
    ) {
      return false;
    }
    return true;
  }
  if (text) {
    const decision = classifyActionableServiceIntent(text, state);
    if (decision.informationalOnly) return false;
    if (decision.createServiceRequest) return true;
    if (decision.actionableServiceIntent) return true;
    if (state.activeLeadId && isNonDemandTurn(text)) return true;
    return false;
  }
  if (state.activeLeadId) return true;
  return false;
}

/** Conversation already holds a real service need (even if this turn is only a slot/ack). */
export function stateCarriesActionableService(state: ConversationState): boolean {
  const service = String(state.primaryService || state.service || "").trim();
  if (service && service !== "unknown" && service !== "other" && service !== "multiple") return true;
  const problem = (state.problem || state.facts?.need || state.facts?.what || "").trim();
  if (problem.length < 8) return false;
  return classifyActionableServiceIntent(problem, state).createServiceRequest;
}

function isSchedulingProgressText(text: string): boolean {
  return (
    isNonDemandTurn(text) ||
    /\b(me\s+sirve|esa\s+hora|ese\s+horario|la\s+primera|la\s+segunda|opci[oó]n\s*\d|\d{1,2}:\d{2}|a\.?\s*m\.?|p\.?\s*m\.?|mañana|pasado\s+mañana|el\s+\d{1,2})\b/i.test(
      text,
    )
  );
}

function resolveService(state: ConversationState, summary: string) {
  let service = state.primaryService || state.service || "";
  if (!playbookById(service) || service === "other" || service === "multiple" || service === "unknown") {
    service = detectServices(`${state.problem} ${summary}`)[0] || "other";
  }
  return service === "unknown" ? "other" : service;
}

function buildRequestPayload(state: ConversationState, summary: string, service: string) {
  const playbook = getPlaybook(service);
  const phone = classifyPhone(state.phone);
  const name = (state.name || "").trim();
  const location = state.location ? `Zona: ${state.location}. ` : "";
  const building = state.facts?.building || state.facts?.ph || "";
  const unit = state.facts?.unit || state.facts?.apartment || "";
  const tower = state.facts?.tower || "";
  const reference = state.facts?.reference || "";
  const propertyBits = [
    state.propertyType ? `Tipo: ${state.propertyType}` : "",
    building ? `PH/Edificio: ${building}` : "",
    tower ? `Torre: ${tower}` : "",
    unit ? `Unidad: ${unit}` : "",
    reference ? `Referencia: ${reference}` : "",
  ]
    .filter(Boolean)
    .join(". ");
  const when = state.preferredTime ? `Preferencia de horario: ${state.preferredTime}. ` : "";
  const message = [
    "[Asistente web Homestead]",
    formatRequestBrief(state, playbook) || summary || state.problem,
    location + (propertyBits ? `${propertyBits}. ` : "") + when,
    state.humanHandoffRequested ? "HUMAN_HANDOFF_REQUESTED" : "",
  ]
    .filter(Boolean)
    .join("\n");
  const property =
    state.propertyType && ["house", "apartment", "ph", "office", "commerce", "other"].includes(state.propertyType)
      ? state.propertyType
      : "other";
  const factsJson = JSON.stringify({
    service,
    facts: state.facts || {},
    photoCount: state.photoCount,
    urgency: state.urgency || "normal",
    bookingStrategy: state.bookingStrategy || playbook.bookingStrategy,
    needsReview: Boolean(state.needsReview || playbook.unknownCatalog),
    location: state.location,
    preferredDate: state.preferredDate || "",
    preferredTime: state.preferredTime || "",
    lifecycle: "COLLECTING_DETAILS",
  });
  return {
    name: name && !GENERIC_NAMES.test(name) ? name : "Cliente web",
    phone: phone.status === "VALID" ? phone.e164 || state.phone.trim() : state.phone.trim() || "",
    email: state.email.trim() || conciergeKnowledge().email || "servicios@homestead.lat",
    property,
    service,
    message,
    factsJson,
  };
}

/** Sync known fields onto an existing HS without creating a new folio. */
export function syncServiceRequestFromState(
  publicId: string,
  state: ConversationState,
  summary: string,
  conversationId = "",
) {
  if (!publicId || publicId.startsWith("DRY-")) return false;
  const service = resolveService(state, summary);
  const payload = buildRequestPayload(state, summary, service);
  const db = getHomesteadDb();
  const row = db.prepare("SELECT public_id FROM service_requests WHERE public_id = ?").get(publicId) as
    | { public_id: string }
    | undefined;
  if (!row) return false;
  db.prepare(
    `UPDATE service_requests
     SET updated_at = ?, name = ?, phone = ?, email = ?, property = ?, service = ?, message = ?, facts_json = ?,
         conversation_id = CASE
           WHEN COALESCE(conversation_id, '') = '' AND ? != '' THEN ?
           ELSE conversation_id
         END
     WHERE public_id = ?`,
  ).run(
    new Date().toISOString(),
    payload.name,
    payload.phone,
    payload.email,
    payload.property,
    payload.service,
    payload.message,
    payload.factsJson,
    conversationId,
    conversationId,
    publicId,
  );
  if (payload.phone && classifyPhone(payload.phone).status === "VALID") {
    ingestCanonicalLead({
      leadId: publicId,
      name: payload.name,
      phone: payload.phone,
      email: payload.email,
      service: payload.service,
      problem: state.problem || payload.message,
      photoCount: state.photoCount || 0,
      source: "WEBSITE_AI_CHAT",
      conversationId,
      location: state.location,
      preferredDate: state.preferredDate || "",
      preferredTimeWindow: state.preferredTime,
      isTest: false,
    });
  }
  if (state.preferredDate || state.preferredTime) {
    saveLeadPreference(publicId, state.preferredDate || "", state.preferredTime);
  }
  return true;
}

async function createEarlyRequest(input: {
  conversationId: string;
  state: ConversationState;
  summary: string;
  utm?: Record<string, string>;
}): Promise<string> {
  const service = resolveService(input.state, input.summary);
  const payload = buildRequestPayload(input.state, input.summary, service);
  const photos = conciergePhotoBuffers(input.conversationId);
  const parsedUtm = parseUtmRecord(input.utm);
  const saved = await persistServiceRequest({
    ...payload,
    photos,
    campaignPublicId: parsedUtm.campaignId,
    piecePublicId: parsedUtm.pieceId,
    utmJson: JSON.stringify(input.utm || {}),
    hsRef: parsedUtm.hsRef,
    isTest: isTestHandoff(input.state, input.utm || {}),
    conversationId: input.conversationId,
  });
  copyConciergePhotosToRequest(input.conversationId, saved.publicId);
  ingestCanonicalLead({
    leadId: saved.publicId,
    name: payload.name,
    phone: payload.phone || saved.phone,
    email: payload.email,
    service: payload.service,
    problem: input.state.problem || payload.message,
    photoCount: photos.length || input.state.photoCount,
    source: "WEBSITE_AI_CHAT",
    conversationId: input.conversationId,
    location: input.state.location,
    preferredDate: input.state.preferredDate || "",
    preferredTimeWindow: input.state.preferredTime,
    utm: input.utm,
    isTest: isTestHandoff(input.state, input.utm || {}),
  });
  if (input.state.preferredDate || input.state.preferredTime) {
    saveLeadPreference(saved.publicId, input.state.preferredDate || "", input.state.preferredTime);
  }
  const notify = !isConciergeDryRun();
  await dispatchServiceRequest(saved, { email: notify, n8n: notify, photos: [] });
  recordFunnelEvent(input.conversationId, "ServiceRequestCreated", { service, lead: saved.publicId });
  logInfo("REQUEST_SERVICE_PERSISTED", {
    contentJobId: saved.publicId,
    stage: service,
    phone: maskPhone(saved.phone),
  });
  return saved.publicId;
}

/**
 * Idempotent: one active HS per service transaction.
 * Creates early on intent; updates as details arrive.
 */
export async function ensureActiveServiceRequest(input: {
  conversationId: string;
  state: ConversationState;
  summary: string;
  conversationLeadId?: string;
  utm?: Record<string, string>;
  userText?: string;
  authorization?: ConversationActionAuthorization;
}): Promise<EnsureRequestResult | null> {
  if (!shouldCreateCanonicalLead()) return null;

  let state = rehydrateRequestFromAppointment(input.state);
  const authoritative = resolveAuthoritativeRequestId(state, input.conversationLeadId || "");
  if (authoritative) {
    state = { ...state, activeLeadId: authoritative };
  }

  const userText = (input.userText || "").trim();
  const resolved = resolveTurnIntent(userText, state);
  const plan = buildTurnActionPlan(resolved, state);
  logTurnLedger({ conversationId: input.conversationId, resolved, plan });
  if (classifyExistingRequestOperation(userText).blocksRequestCreation) {
    const keep = String(state.activeLeadId || authoritative || "");
    if (keep && !keep.startsWith("DRY-")) {
      return {
        publicId: keep,
        created: false,
        updated: false,
        announce: false,
      };
    }
    return null;
  }
  const intent = userText ? classifyActionableServiceIntent(userText, state) : null;
  if (intent?.informationalOnly && !hasActiveBookedAppointment(state)) {
    if (authoritative || state.activeLeadId) {
      return {
        publicId: String(state.activeLeadId || authoritative),
        created: false,
        updated: false,
        announce: false,
      };
    }
    return null;
  }

  if (
    !hasValidServiceIntent(state, userText) &&
    !hasActiveBookedAppointment(state) &&
    !(state.activeLeadId || authoritative)
  ) {
    return null;
  }

  const existing = state.activeLeadId || authoritative || "";
  const remainderService = userText ? serviceAfterNewRequestOperator(userText) : "";
  const pendingSecondService = String(state.facts?.pendingSecondService || "").trim();
  const targetNewService = remainderService || pendingSecondService || "";

  // Never create a new HS while an active appointment exists for this conversation.
  if (!existing && hasActiveBookedAppointment(state) && !targetNewService) {
    state = rehydrateRequestFromAppointment(state);
  }

  let finalExisting = state.activeLeadId || resolveAuthoritativeRequestId(state, input.conversationLeadId || "");
  if (targetNewService && finalExisting && !finalExisting.startsWith("DRY-")) {
    const existingRow = getRequestByPublicId(finalExisting);
    if (existingRow && existingRow.service !== targetNewService) {
      finalExisting = "";
    }
  }

  if (finalExisting && !finalExisting.startsWith("DRY-")) {
    const existingRow = getRequestByPublicId(finalExisting);
    // Never overwrite an open HS with a divergent second-trade payload.
    if (existingRow && targetNewService && existingRow.service !== targetNewService) {
      return { publicId: finalExisting, created: false, updated: false, announce: false };
    }
    syncServiceRequestFromState(finalExisting, state, input.summary, input.conversationId);
    copyConciergePhotosToRequest(input.conversationId, finalExisting);
    return { publicId: finalExisting, created: false, updated: true, announce: false };
  }

  if (hasActiveBookedAppointment(state) && !targetNewService) {
    const fromAppt = resolveAuthoritativeRequestId(state, input.conversationLeadId || "");
    if (fromAppt) {
      syncServiceRequestFromState(fromAppt, state, input.summary, input.conversationId);
      return { publicId: fromAppt, created: false, updated: true, announce: false };
    }
  }

  if (!hasValidServiceIntent(state, userText)) return null;

  if (!input.authorization) return null;
  if (!input.authorization.allowed) return null;

  // New folio for an explicit second trade must use that trade, not the parked request's service.
  if (targetNewService) {
    state = {
      ...state,
      primaryService: targetNewService,
      service: targetNewService,
      activeLeadId: "",
    };
  }

  const created = await createEarlyRequest({ ...input, state });
  return { publicId: created, created: true, updated: false, announce: true };
}

export function requestFolioIntro(publicId: string, serviceLabel: string) {
  const label = serviceLabel ? ` de ${serviceLabel.toLowerCase()}` : "";
  return `Quedó registrada ${publicId}${label}. Seguimos con lo que haga falta.`;
}

export function requestFolioBookingConfirm(publicId: string, when: string, serviceLabel: string) {
  const svc = serviceLabel ? ` ${serviceLabel.toLowerCase()}` : "";
  return `Listo. Tu solicitud ${publicId}${svc ? ` (${svc.trim()})` : ""} quedó agendada para ${when}.`;
}

/**
 * Card fields are sourced from persisted HS + active appointment when available.
 * Conversation memory alone must not invent serviceLabel/when.
 */
export function buildRequestCard(state: ConversationState, publicId: string) {
  if (!publicId || publicId.startsWith("DRY-")) return null;
  const row = getRequestByPublicId(publicId);
  // Prefer DB trade for the folio — never fall back to a parked/prior conversation service.
  const service = String(row?.service || "").trim() ||
    (state.activeLeadId === publicId
      ? String(state.primaryService || state.service || "").trim()
      : "");
  const playbook = service ? getPlaybook(service) : null;
  const requestCancelled = Boolean(row && /^(CANCELLED|COMPLETED)$/i.test(String(row.status || "")));

  // Prefer live DB row for this lead; state.appointmentId only when it belongs to this folio.
  let apptLive: { date: string; startTime: string; status: string } | null = null;
  const leadApptId = getActiveAppointmentIdForLead(publicId);
  const stateApptId =
    state.appointmentId && state.activeLeadId === publicId ? state.appointmentId : "";
  for (const id of [leadApptId, stateApptId].filter(Boolean)) {
    const appt = getAppointment(id);
    if (appt && !/^(CANCELLED|COMPLETED)$/i.test(String(appt.status || ""))) {
      apptLive = { date: appt.date, startTime: appt.startTime, status: String(appt.status || "") };
      break;
    }
  }

  // Live appointment only — never surface a cancelled cita as when.
  // Client preference (if any) is separate so cancel-only-appt leaves when empty.
  const when = apptLive
    ? `${apptLive.date} ${apptLive.startTime}`
    : state.pendingSlot?.date && state.pendingSlot?.time && state.activeLeadId === publicId
      ? `${state.pendingSlot.date} ${state.pendingSlot.time}`
      : "";
  const preferredWhen =
    !apptLive &&
    !(state.pendingSlot?.date && state.pendingSlot?.time) &&
    state.preferredDate &&
    state.preferredTime &&
    state.activeLeadId === publicId
      ? `${state.preferredDate} ${state.preferredTime}`
      : "";

  const pendingCancel =
    state.facts?.pendingAction === "CONFIRM_CANCEL_REQUEST" ||
    state.facts?.pendingConfirmation === "CANCEL_REQUEST";

  return {
    publicId,
    serviceLabel: playbook?.label || service || "",
    status: requestCancelled
      ? ("cancelled" as const)
      : pendingCancel
        ? ("cancel_pending" as const)
        : apptLive
          ? ("scheduled" as const)
          : ("open" as const),
    when,
    ...(preferredWhen ? { preferredWhen } : {}),
  };
}
