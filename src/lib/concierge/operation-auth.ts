/**
 * Server-side authorization for cancel / book / reconcile.
 * The model never supplies the authorizing token or customerConfirmed.
 */
import { createHash, randomBytes } from "node:crypto";
import type { ConversationState } from "@/lib/concierge-store";

const CANCEL_TTL_MS = 15 * 60 * 1000;

export type PendingCancelAuth = {
  action: "CANCEL_REQUEST" | "CANCEL_APPOINTMENT";
  targetId: string;
  conversationId: string;
  preparedTurnId: string;
  stateVersion: number;
  expiresAt: string;
  tokenHash: string;
  consumedAt: string;
};

function fold(text: string) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function hashAuthToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Parse a spoken/typed clock in the client message → HH:MM 24h, or "". */
export function parseSpokenClock24(text: string): string {
  const t = fold(text);
  const clock12 = t.match(/(\d{1,2}):(\d{2})\s*([ap])\.?\s*m\.?/);
  if (clock12) {
    const hour12 = Number(clock12[1]);
    const mm = clock12[2].padStart(2, "0");
    const isPm = clock12[3] === "p";
    let h24 = hour12 % 12;
    if (isPm) h24 += 12;
    if (!isPm && hour12 === 12) h24 = 0;
    return `${String(h24).padStart(2, "0")}:${mm}`;
  }
  const clock24 = t.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (clock24 && !/[ap]\.?\s*m\.?/.test(t)) {
    return `${clock24[1].padStart(2, "0")}:${clock24[2]}`;
  }
  // "a las 10 de la mañana/tarde"
  const spoken = t.match(/\b(?:a\s+las|las)\s+(\d{1,2})(?::(\d{2}))?\s*(?:de\s+la\s+)?(manana|tarde|noche)?\b/);
  if (spoken) {
    let h = Number(spoken[1]) % 12;
    const mm = (spoken[2] || "00").padStart(2, "0");
    const period = spoken[3] || "";
    if (period === "tarde" || period === "noche") h += 12;
    if (period === "manana" && Number(spoken[1]) === 12) h = 0;
    // Without period, ambiguous — do not invent PM.
    if (!period && Number(spoken[1]) <= 12) {
      return "";
    }
    return `${String(h).padStart(2, "0")}:${mm}`;
  }
  return "";
}

function clientRejectsSlot(text: string): boolean {
  const t = fold(text);
  return (
    /\bno\s+(me\s+)?sirve\b/.test(t) ||
    /\bno\s+quiero\s+(ese|esa|el|la|ese\s+horario)?/.test(t) ||
    /\bmejor\s+no\b/.test(t) ||
    /\bno\s+ese\b/.test(t) ||
    /\bdescart(o|a|amos)\b/.test(t)
  );
}

function clientInquiresAvailability(text: string): boolean {
  const t = fold(text);
  if (clientRejectsSlot(text)) return false;
  if (/\b(me\s+sirve|quiero\s+(ese|esa|el|reserv|agend)|reserv[ae]|agend[ae]|confirmo\s+ese)\b/.test(t)) {
    return false;
  }
  return (
    /\?/.test(text) ||
    /\b(tienen|hay|podr[ií]an|disponible|disponibilidad|abre[n]?)\b/.test(t)
  );
}

function clientUnsureWhen(text: string): boolean {
  const t = fold(text);
  return (
    /\bno\s+s[eé]\s+cu[aá]ndo\b/.test(t) ||
    /\btodav[ií]a\s+no\s+s[eé]\b/.test(t) ||
    /\baun\s+no\s+s[eé]\b/.test(t) ||
    /\bdespues\s+te\s+digo\b/.test(t) ||
    /\bluego\s+te\s+digo\b/.test(t)
  );
}

/** Explicit affirmative selection language (not mere presence of a number). */
function hasSelectionAffirmation(text: string): boolean {
  const t = fold(text);
  return /\b(me\s+sirve|esa|este|la\s+de|quiero\s+(ese|esa|el|la)?|reserv[ae]|agend[ae]|dale|ok|de\s+acuerdo|perfecto|ese\s+horario|esa\s+hora)\b/.test(
    t,
  );
}

/** Client affirms cancellation of the pending cancel — not a booking, not a bare "confirmo". */
export function clientAffirmsCancellation(text: string): boolean {
  const t = fold(text);
  if (!t) return false;
  if (clientDeniesCancellation(text)) return false;
  if (/\bconfirmo\s+(la\s+)?(hora|horario|cita|visita)\b/.test(t)) return false;
  if (/^confirmo([\s!.?]*)$/.test(t)) return false;

  if (/^(si|ok|okay|dale|afirmativo|de acuerdo|procede)([\s!.?]*)$/.test(t)) return true;
  if (/\b(si),?\s*(por\s+favor\s+)?(cancel|confirma\s+la\s+cancel)/.test(t)) return true;
  if (/^confirmo\s+la\s+cancelaci[oó]n([\s!.?]*)$/.test(t)) return true;
  if (/^(cancel[ae]|adelante|procede\s+a\s+cancelar)([\s!.?]*)$/.test(t)) return true;
  return false;
}

export function clientDeniesCancellation(text: string): boolean {
  const t = fold(text);
  if (/^(no|nop|nel)([\s!.?]*)$/.test(t)) return true;
  if (/\bno\s+confirm/.test(t)) return true;
  if (/\bno\s+cancel/.test(t)) return true;
  if (/\b(si).*\bno\s+cancel/.test(t)) return true;
  if (/\btodav[ií]a\s+no\b/.test(t)) return true;
  if (/\baun\s+no\b/.test(t) && /\b(cancel|confirm)/.test(t)) return true;
  if (/\bmejor\s+no\b/.test(t)) return true;
  if (/\bdeja(lo)?\s+asi\b/.test(t)) return true;
  return false;
}

/** Client already chose a separate second-service request (skip re-asking). */
export function clientAffirmsSecondService(text: string): boolean {
  const t = fold(text);
  if (/\bpor\s+separado\b/.test(t)) return true;
  if (/\b(abre|crea|registra|abrir|crear|registrar)\b.*\b(nueva\s+)?solicitud\b/.test(t)) return true;
  if (/\b(nueva|otra)\s+solicitud\b/.test(t) && /\b(electric|plomer|pintur|cerraj|aire|tomacorriente)\w*\b/.test(t)) {
    return true;
  }
  if (/\bopci[oó]n\s*2\b/.test(t) || /\babrir\s+otra\b/.test(t)) return true;
  return false;
}

export function createPendingCancelAuth(input: {
  action: "CANCEL_REQUEST" | "CANCEL_APPOINTMENT";
  targetId: string;
  conversationId: string;
  preparedTurnId: string;
  stateVersion: number;
  now?: Date;
}): { auth: PendingCancelAuth; tokenPlain: string; clientPrompt: string } {
  const tokenPlain = randomBytes(16).toString("hex");
  const now = input.now || new Date();
  const auth: PendingCancelAuth = {
    action: input.action,
    targetId: input.targetId,
    conversationId: input.conversationId,
    preparedTurnId: input.preparedTurnId,
    stateVersion: input.stateVersion,
    expiresAt: new Date(now.getTime() + CANCEL_TTL_MS).toISOString(),
    tokenHash: hashAuthToken(tokenPlain),
    consumedAt: "",
  };
  const what =
    input.action === "CANCEL_APPOINTMENT"
      ? "solo la cita (la solicitud queda abierta)"
      : `la solicitud ${input.targetId}`;
  return {
    auth,
    tokenPlain,
    clientPrompt: `¿Confirmas que cancelo ${what}? Responde "sí" para confirmar o "no" para dejarlo como está.`,
  };
}

export function parsePendingCancelAuth(raw: string | undefined): PendingCancelAuth | null {
  if (!raw?.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as PendingCancelAuth;
    if (!parsed?.action || !parsed.targetId || !parsed.tokenHash || !parsed.expiresAt) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function serializePendingCancelAuth(auth: PendingCancelAuth): string {
  return JSON.stringify(auth);
}

export type CancelConfirmResult =
  | { ok: true; auth: PendingCancelAuth }
  | { ok: false; code: string; message: string };

export function verifyCancelConfirmation(input: {
  conversationId: string;
  userText: string;
  state: ConversationState;
  now?: Date;
  /** Live conversation state_version; when provided must match auth.stateVersion. */
  stateVersion?: number;
}): CancelConfirmResult {
  const auth = parsePendingCancelAuth(input.state.facts?.pendingCancelAuth);
  if (!auth) {
    return { ok: false, code: "no_pending", message: "No hay cancelación pendiente autorizada" };
  }
  if (auth.conversationId !== input.conversationId) {
    return { ok: false, code: "conversation_mismatch", message: "No autorizado" };
  }
  if (auth.consumedAt) {
    return { ok: false, code: "already_consumed", message: "Esa confirmación ya fue usada" };
  }
  const now = input.now || new Date();
  if (Date.parse(auth.expiresAt) < now.getTime()) {
    return { ok: false, code: "expired", message: "La confirmación de cancelación venció; pídela de nuevo" };
  }
  if (
    typeof input.stateVersion === "number" &&
    Number.isFinite(input.stateVersion) &&
    auth.stateVersion > 0 &&
    input.stateVersion < auth.stateVersion
  ) {
    return {
      ok: false,
      code: "stale_version",
      message: "El estado de la conversación cambió; hay que preparar la cancelación de nuevo",
    };
  }
  if (clientDeniesCancellation(input.userText)) {
    return { ok: false, code: "denied", message: "Entendido, no cancelo nada" };
  }
  if (!clientAffirmsCancellation(input.userText)) {
    return {
      ok: false,
      code: "not_affirmed",
      message: "Necesito un sí claro a la cancelación (no basta confirmar otra cosa)",
    };
  }
  if (auth.action === "CANCEL_REQUEST") {
    const live = input.state.activeLeadId || "";
    if (!live || live !== auth.targetId) {
      return {
        ok: false,
        code: "target_changed",
        message: "La solicitud a cancelar ya no es la misma; hay que preparar la cancelación de nuevo",
      };
    }
  } else {
    const live = input.state.appointmentId || "";
    if (!live || live !== auth.targetId) {
      return {
        ok: false,
        code: "target_changed",
        message: "La cita a cancelar ya no es la misma; hay que preparar la cancelación de nuevo",
      };
    }
  }
  return { ok: true, auth };
}

const SLOT_OFFER_TTL_MS = 30 * 60 * 1000;

/**
 * Evidence that the client selected this offered slot (not just the model).
 * Model-supplied args.date/time alone never authorize.
 */
export function clientSelectedOfferedSlot(
  state: ConversationState,
  date: string,
  time: string,
  userText: string,
  now?: Date,
): { ok: true } | { ok: false; code: string; message: string } {
  const offered = state.offeredSlots || [];
  if (!offered.length || !state.awaitingSlotSelection) {
    return { ok: false, code: "no_active_offer", message: "No hay oferta de horarios activa" };
  }
  const offeredAt = state.lastAvailabilityAt || state.facts?.slotOfferExpiresHint || "";
  if (offeredAt) {
    const age = (now || new Date()).getTime() - Date.parse(offeredAt);
    if (Number.isFinite(age) && age > SLOT_OFFER_TTL_MS) {
      return {
        ok: false,
        code: "offer_expired",
        message: "La oferta de horarios venció; consulta disponibilidad de nuevo",
      };
    }
  }
  const match = offered.find((s) => s.date === date && s.time === time);
  if (!match) {
    return {
      ok: false,
      code: "slot_not_offered",
      message: "Ese horario no está entre las opciones activas ofrecidas al cliente",
    };
  }
  if (clientRejectsSlot(userText)) {
    return { ok: false, code: "client_rejected_slot", message: "El cliente rechazó ese horario" };
  }
  if (clientInquiresAvailability(userText)) {
    return {
      ok: false,
      code: "inquiry_not_selection",
      message: "El cliente pregunta por disponibilidad; debo consultar, no reservar",
    };
  }
  if (clientUnsureWhen(userText)) {
    return {
      ok: false,
      code: "no_target_time",
      message: "El cliente aún no eligió un horario concreto",
    };
  }

  const t = fold(userText);
  const spoken = parseSpokenClock24(userText);
  // Meridiem / explicit clock in the message must equal the candidate — never map a.m.→p.m.
  if (spoken && spoken !== time) {
    return {
      ok: false,
      code: "clock_mismatch",
      message: "El horario mencionado por el cliente no coincide con el candidato a reservar",
    };
  }
  if (spoken && spoken === time && hasSelectionAffirmation(userText)) {
    return { ok: true };
  }

  const labelFold = fold(String(match.label || ""));
  if (labelFold && t.includes(labelFold) && hasSelectionAffirmation(userText)) {
    return { ok: true };
  }

  // Ordinal pick against the offer list
  const idx = offered.findIndex((s) => s.date === date && s.time === time);
  if (idx === 0 && /\b(la\s+primera|opcion\s*1|opci[oó]n\s*1|el\s+primero)\b/.test(t)) return { ok: true };
  if (idx === 1 && /\b(la\s+segunda|opcion\s*2|opci[oó]n\s*2)\b/.test(t)) return { ok: true };
  if (idx >= 0 && new RegExp(`\\b(opcion|opci[oó]n)\\s*${idx + 1}\\b`).test(t)) return { ok: true };

  // Single offered slot + bare affirmative
  if (offered.length === 1 && /^(si|ok|okay|dale|me\s+sirve|esa)([\s!.?]*)$/.test(t)) return { ok: true };

  return {
    ok: false,
    code: "no_client_selection",
    message: "El cliente no seleccionó ese horario en su mensaje; no puedo reservar solo porque el modelo lo propuso",
  };
}

/** Client named a concrete target slot for reschedule (with or without an active offer). */
export function clientNamedRescheduleTarget(
  userText: string,
  date: string,
  time: string,
): { ok: true } | { ok: false; code: string; message: string } {
  if (clientUnsureWhen(userText)) {
    return {
      ok: false,
      code: "no_target_time",
      message: "El cliente quiere reprogramar pero aún no eligió cuándo",
    };
  }
  if (clientRejectsSlot(userText)) {
    return { ok: false, code: "client_rejected_slot", message: "El cliente rechazó ese horario" };
  }
  const spoken = parseSpokenClock24(userText);
  if (!spoken) {
    return {
      ok: false,
      code: "no_client_selection",
      message: "Falta un horario concreto dicho por el cliente para reprogramar",
    };
  }
  if (spoken !== time) {
    return {
      ok: false,
      code: "clock_mismatch",
      message: "El horario del cliente no coincide con el candidato del modelo",
    };
  }
  const t = fold(userText);
  if (!/\b(reprogram\w*|cambiar|mover|para|a\s+las|me\s+sirve|quiero)\b/.test(t)) {
    return {
      ok: false,
      code: "no_client_selection",
      message: "No hay evidencia de que el cliente eligió ese horario para reprogramar",
    };
  }
  return { ok: true };
}

export function requestVisibleToConversation(
  conversationId: string,
  publicId: string,
  state: ConversationState,
  rowConversationId: string,
): boolean {
  if (!publicId || !conversationId) return false;
  if (rowConversationId && rowConversationId === conversationId) return true;
  if (state.activeLeadId === publicId) return true;
  if (state.facts?.lastCancelledRequestId === publicId) return true;
  if (state.facts?.parkedRequestId === publicId) return true;
  const listed = (state.facts?.knownRequestIds || "").split("|").filter(Boolean);
  if (listed.includes(publicId)) return true;
  return false;
}
