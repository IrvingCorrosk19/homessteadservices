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

/** Client affirms cancellation of the pending cancel — not a booking, not a bare "confirmo". */
export function clientAffirmsCancellation(text: string): boolean {
  const t = fold(text);
  if (!t) return false;
  // Explicit refusals / mixed intents
  if (
    /\bno\b/.test(t) &&
    /\b(confirm|cancel)/.test(t)
  ) {
    return false;
  }
  if (/\b(pero\s+)?no\s+cancel|no\s+quiero\s+cancel|mejor\s+no\s+cancel|deja(lo)?\s+asi\b/.test(t)) {
    return false;
  }
  if (/\bconfirmo\s+(la\s+)?(hora|horario|cita|visita)\b/.test(t)) return false;
  if (/\bconfirmo\b/.test(t) && /\bno\s+(la\s+)?cancel/.test(t)) return false;
  // Bare "confirmo" is ambiguous — do not authorize cancel
  if (/^confirmo([\s!.?]*)$/.test(t)) return false;

  if (/^(si|ok|okay|dale|afirmativo|de acuerdo|procede)([\s!.?]*)$/.test(t)) return true;
  if (/\b(si|sí),?\s*(por\s+favor\s+)?(cancel|confirma\s+la\s+cancel)/.test(t)) return true;
  if (/^confirmo\s+la\s+cancelaci[oó]n([\s!.?]*)$/.test(t)) return true;
  if (/^(cancel[ae]|adelante|procede\s+a\s+cancelar)([\s!.?]*)$/.test(t)) return true;
  return false;
}

export function clientDeniesCancellation(text: string): boolean {
  const t = fold(text);
  if (/^(no|nop|nel)([\s!.?]*)$/.test(t)) return true;
  if (/\bno\s+confirm/.test(t)) return true;
  if (/\bno\s+cancel/.test(t)) return true;
  if (/\b(si|sí).*\bno\s+cancel/.test(t)) return true;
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
  // Target still matches live state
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

/** Evidence that the client selected this offered slot (not just the model). */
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
  const t = fold(userText);
  const hm = time.replace(/^0/, "");
  const hmFull = time;
  const selectedFact = state.facts?.selectedSlot || "";
  if (selectedFact === `${date}T${time}`) return { ok: true };

  // Chip / spoken 12h labels ("2:00 p. m.") must match internal HH:MM (14:00).
  const clock12 = t.match(/(\d{1,2}):(\d{2})\s*([ap])\.?\s*m\.?/);
  if (clock12) {
    const hour12 = Number(clock12[1]);
    const mm = clock12[2].padStart(2, "0");
    const isPm = clock12[3] === "p";
    let h24 = hour12 % 12;
    if (isPm) h24 += 12;
    if (!isPm && hour12 === 12) h24 = 0;
    const want = `${String(h24).padStart(2, "0")}:${mm}`;
    if (want === time || want === hmFull) {
      if (/\b(esa|este|la\s+de|me\s+sirve|quiero|reserv|agend|ok|si|dale)\b/.test(t) || t.length <= 28) {
        return { ok: true };
      }
    }
  }
  const labelFold = fold(String(match.label || ""));
  if (labelFold && t.includes(labelFold.replace(/\s+/g, " ")) && /\b(esa|este|la\s+de|me\s+sirve|quiero|reserv|agend|ok|si|dale)\b/.test(t)) {
    return { ok: true };
  }

  const hourNum = Number(time.slice(0, 2));
  const hour12 = hourNum % 12 || 12;
  const spokenHour =
    new RegExp(`\\b${hourNum}\\b`).test(t) ||
    new RegExp(`\\b${hour12}\\b`).test(t) ||
    new RegExp(`\\b(a\\s+las|las)\\s+${hour12}\\b`).test(t) ||
    new RegExp(`\\b${hour12}\\s+de\\s+la\\s+(manana|tarde|noche)\\b`).test(t);

  // Explicit time mention (24h, 12h spoken, or bare hour)
  if (t.includes(hmFull) || t.includes(hm) || spokenHour) {
    if (
      /\b(esa|este|la\s+de|me\s+sirve|quiero|reserv|agend|reprogram|cambiar|necesito|ok|si|dale)\b/.test(t) ||
      t.length <= 24
    ) {
      return { ok: true };
    }
  }
  // Ordinal pick
  const idx = offered.findIndex((s) => s.date === date && s.time === time);
  if (idx === 0 && /\b(la\s+primera|opcion\s*1|opci[oó]n\s*1|el\s+primero)\b/.test(t)) return { ok: true };
  if (idx === 1 && /\b(la\s+segunda|opcion\s*2|opci[oó]n\s*2)\b/.test(t)) return { ok: true };
  if (idx >= 0 && new RegExp(`\\b(opcion|opci[oó]n)\\s*${idx + 1}\\b`).test(t)) return { ok: true };
  // Affirmative after single slot
  if (offered.length === 1 && /^(si|ok|okay|dale|me\s+sirve|esa)([\s!.?]*)$/.test(t)) return { ok: true };

  return {
    ok: false,
    code: "no_client_selection",
    message: "El cliente no seleccionó ese horario en su mensaje; no puedo reservar solo porque el modelo lo propuso",
  };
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
