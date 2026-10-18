/**
 * Real Concierge agent loop: OpenAI tool-calling ↔ backend business tools.
 * n8n coordinates entry/timeout; this module owns interpretation + execution authority.
 */
import { conciergeApiKey, conciergeModel, isConciergeDryRun, conciergeTurnTimeoutMs } from "@/lib/concierge-flags";
import { isControlIsolated, recordSimulatedCall } from "@/lib/control-isolation";
import {
  getConversation,
  recentMessages,
  touchConversation,
  type ConversationState,
} from "@/lib/concierge-store";
import { buildSessionSnapshot } from "@/lib/concierge-transaction";
import { parseNaturalDateTime } from "@/lib/concierge-datetime";
import { answerOperationsQuestion } from "@/lib/concierge/operations-qa";
import { applyPackedExtraction } from "@/lib/concierge/packed-extraction";
import { syncServiceRequestFromState } from "@/lib/concierge/service-request-lifecycle";
import { hasActionableNeed } from "@/lib/concierge/compose-conversational-ask";
import { buildAgentSystemPrompt, AGENT_PROMPT_VERSION } from "@/lib/concierge/agent-prompt";
import { classifyPhone } from "@/lib/phone";
import {
  toolGetContext,
  toolSaveFacts,
  toolUpsertRequest,
  toolCheckAvailability,
  toolBookAppointment,
  toolReschedule,
  toolCancel,
  toolBusinessContact,
  toolHumanHandoff,
  toolListServices,
  toolReconcileRequest,
  toolSecondServiceAsk,
  toolFinalizeTurn,
  buildPersistedCancelDenyReply,
} from "@/lib/concierge/business-tools";
import { bumpConversationStateVersion, claimTurn, getTurn, updateTurn } from "@/lib/concierge/turn-store";
import type { ToolResultEnvelope, TurnReplyPayload } from "@/lib/concierge/turn-protocol";
import { clientAffirmsCancellation, clientDeniesCancellation } from "@/lib/concierge/operation-auth";
import { isTestInjectionActive } from "@/lib/concierge/test-injection";
import { getAppointment, getActiveAppointmentIdForLead } from "@/lib/revenue-store";
import { isLocationExplicitCorrection } from "@/lib/concierge/schedule-phrases";
import { logError, logInfo } from "@/lib/log";
import { CONCIERGE_BUILD_MARKER } from "@/lib/concierge-knowledge";

const MAX_ROUNDS = 5;
/** Per-round model call cap; overall turn budget is separate and stricter. */
const MODEL_TIMEOUT_MS = 25_000;
/** Leave headroom under typical n8n/workflow 90s wall clock. */
const TURN_BUDGET_MS = () => Math.min(Math.max(conciergeTurnTimeoutMs(), 45_000), 75_000);

export type AgentTurnTrace = {
  modelCalled: boolean;
  model: string;
  promptVersion: string;
  promptHash: string;
  providerRequestId: string;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  toolsProposed: string[];
  toolsExecuted: Array<{ name: string; ok: boolean; code?: string }>;
  exception?: string;
};

type ChatMessage =
  | { role: "system" | "user" | "assistant"; content: string; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

/** Allow real OpenAI during isolated data tests when explicitly enabled. */
export function allowConciergeRealModel(): boolean {
  return (
    process.env.AI_CONCIERGE_REAL_MODEL === "true" ||
    process.env.AI_CONCIERGE_ALLOW_REAL_OPENAI === "true"
  );
}

const AGENT_OPENAI_TOOLS = [
  {
    type: "function",
    function: {
      name: "get_context",
      description: "Lee el estado autorizado de la conversación (sin teléfono completo).",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "save_facts",
      description:
        "Guarda hechos o correcciones del cliente. No usa esto para cambiar estados protegidos (folios, citas, cancelaciones).",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string" },
          phone: { type: "string" },
          location: { type: "string" },
          problem: { type: "string" },
          primaryService: {
            type: "string",
            description: "ac|plumbing|painting|electrical|locksmith|repairs|remodeling|other",
          },
          preferredDateText: { type: "string", description: "Ej. mañana, viernes, manana" },
          preferredTimeText: { type: "string", description: "Ej. 3 de la tarde, 15:00" },
          contactDeferred: { type: "boolean" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_services",
      description: "Catálogo oficial Homestead.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "answer_official_faq",
      description: "Responde dudas de cobertura/proceso/ubicación con información oficial aprobada.",
      parameters: {
        type: "object",
        properties: { question: { type: "string" } },
        required: ["question"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "business_contact",
      description: "Contacto comercial verificado de Homestead (no el del cliente).",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "upsert_request",
      description:
        "Crea o actualiza la solicitud HS. Requiere necesidad accionable; el servidor valida teléfono/zona. Genera notificación de nueva solicitud sin necesitar cita.",
      parameters: {
        type: "object",
        properties: {
          note: { type: "string", description: "Resumen breve del turno para persistencia" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "check_availability",
      description: "Consulta disponibilidad real. Usa dateText/timeText en lenguaje natural.",
      parameters: {
        type: "object",
        properties: {
          dateText: { type: "string" },
          timeText: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "book_appointment",
      description:
        "Reserva un cupo ya ofrecido (date YYYY-MM-DD, time HH:MM). Solo confirma si el servidor lo persiste.",
      parameters: {
        type: "object",
        properties: {
          date: { type: "string" },
          time: { type: "string" },
        },
        required: ["date", "time"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "reschedule",
      description: "Reprograma la cita activa a date/time, o pide nuevos cupos si faltan.",
      parameters: {
        type: "object",
        properties: {
          date: { type: "string" },
          time: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "prepare_cancel",
      description: "Prepara cancelación (solicitud o solo cita). Luego pide confirmación al cliente.",
      parameters: {
        type: "object",
        properties: {
          scope: { type: "string", enum: ["request", "appointment"] },
        },
        required: ["scope"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "confirm_cancel",
      description:
        "Ejecuta cancelación solo si hay confirmación pendiente en servidor y el cliente afirmó en este mensaje.",
      parameters: {
        type: "object",
        properties: {
          scope: { type: "string", enum: ["request", "appointment"] },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "second_service",
      description: "Cuando el cliente pide otro oficio con HS activa: ofrece elegir continuar o abrir otra.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "human_handoff",
      description: "Solicita atención humana.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "reconcile_request",
      description: "Consulta estado persistido de un folio HS si hubo incertidumbre.",
      parameters: {
        type: "object",
        properties: { publicId: { type: "string" } },
        required: ["publicId"],
      },
    },
  },
] as const;

function redact(text: string): string {
  return String(text || "")
    .replace(/\b(?:\+?507[\s-]?)?\d{3,4}[\s-]?\d{4}\b/g, "[phone]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .slice(0, 1200);
}

function foldTypos(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\batre\b/gi, "tarde")
    .replace(/\boarece\b/gi, "parece")
    .replace(/\bobarrio\b/gi, "el barrio")
    .replace(/\blava\s*manos\b/gi, "lavamanos");
}

function stateBlock(state: ConversationState): string {
  return JSON.stringify({
    name: state.name || null,
    phone: state.contactStatus === "VALID" ? "valid" : state.contactStatus || "missing",
    location: state.location || null,
    service: state.primaryService || state.service || null,
    problem: (state.problem || "").slice(0, 240) || null,
    preferredDate: state.preferredDate || null,
    preferredTime: state.preferredTime || null,
    preferredRaw: state.facts?.preferredWhenRaw || null,
    activeLeadId: state.activeLeadId || null,
    appointmentId: state.appointmentId || null,
    offeredSlots: (state.offeredSlots || []).slice(0, 6).map((s) => ({
      date: s.date,
      time: s.time,
      label: s.label,
    })),
    pendingConfirmation: state.facts?.pendingConfirmation || null,
    contactDeferred: state.facts?.contactDeferred === "1",
    photoCount: state.photoCount || 0,
  });
}

async function callOpenAi(
  messages: ChatMessage[],
  timeoutMs = MODEL_TIMEOUT_MS,
): Promise<{
  message: { content?: string; tool_calls?: ToolCall[] };
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  requestId: string;
  latencyMs: number;
  model: string;
}> {
  const model = conciergeModel();
  if (!conciergeApiKey()) throw new Error("openai_key_missing");
  if (isControlIsolated() && !allowConciergeRealModel()) {
    recordSimulatedCall("openai", "concierge-agent");
    throw new Error("openai_isolated");
  }
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${conciergeApiKey()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.4,
        tools: AGENT_OPENAI_TOOLS,
        tool_choice: "auto",
        messages,
      }),
      signal: controller.signal,
    });
    const requestId = response.headers.get("x-request-id") || "";
    const latencyMs = Date.now() - started;
    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      throw new Error(`openai_${response.status}:${errText.slice(0, 120)}`);
    }
    const data = (await response.json()) as {
      id?: string;
      choices?: Array<{ message?: { content?: string; tool_calls?: ToolCall[] } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    return {
      message: data.choices?.[0]?.message || { content: "" },
      usage: data.usage,
      requestId: requestId || data.id || "",
      latencyMs,
      model,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function executeAgentTool(
  conversationId: string,
  userText: string,
  turnId: string,
  name: string,
  args: Record<string, unknown>,
  utm?: Record<string, string>,
): Promise<ToolResultEnvelope> {
  switch (name) {
    case "get_context":
      return toolGetContext(conversationId);
    case "list_services":
      return toolListServices();
    case "business_contact":
      return toolBusinessContact();
    case "human_handoff":
      return toolHumanHandoff(conversationId);
    case "second_service":
      return toolSecondServiceAsk(conversationId, userText);
    case "reconcile_request":
      // conversationId is server-bound; model cannot expand authorized scope.
      return toolReconcileRequest(conversationId, String(args.publicId || ""));
    case "answer_official_faq": {
      const q = String(args.question || userText);
      const ops = answerOperationsQuestion(q);
      return {
        ok: true,
        tool: "answer_official_faq",
        data: { handled: ops.handled, reply: ops.reply || "", question: q.slice(0, 200) },
      };
    }
    case "save_facts": {
      const patch: Record<string, string> = {};
      if (args.name) patch.name = String(args.name);
      if (args.phone) patch.phone = String(args.phone);
      if (args.location) patch.location = String(args.location);
      if (args.problem) patch.problem = String(args.problem);
      // Do not let the model retarget service on an existing HS via save_facts.
      const live = getConversation(conversationId);
      const locked = Boolean(live?.state.activeLeadId && !live.state.activeLeadId.startsWith("DRY-"));
      if (args.primaryService && !locked) patch.primaryService = String(args.primaryService);
      const saved = toolSaveFacts(conversationId, patch);
      const conv = getConversation(conversationId);
      if (conv) {
        const facts = { ...(conv.state.facts || {}) };
        if (args.contactDeferred === true) facts.contactDeferred = "1";
        const dateText = foldTypos(String(args.preferredDateText || ""));
        const timeText = foldTypos(String(args.preferredTimeText || ""));
        const combined = [dateText, timeText].filter(Boolean).join(" ").trim() || foldTypos(userText);
        const parsed = parseNaturalDateTime(combined);
        let state = { ...conv.state, facts };
        if (parsed.date) state.preferredDate = parsed.date;
        if (parsed.time) state.preferredTime = parsed.time;
        if (parsed.raw) facts.preferredWhenRaw = parsed.raw.slice(0, 160);
        if (parsed.date || parsed.time || args.contactDeferred === true) {
          state = { ...state, facts };
          touchConversation(conversationId, { state });
          bumpConversationStateVersion(conversationId);
        }
      }
      return saved;
    }
    case "upsert_request":
      return toolUpsertRequest(
        conversationId,
        String(args.note || userText || "continuar"),
        utm,
      );
    case "check_availability": {
      const dateText = foldTypos(String(args.dateText || ""));
      const timeText = foldTypos(String(args.timeText || ""));
      const combined = [dateText, timeText].filter(Boolean).join(" ") || foldTypos(userText);
      const parsed = parseNaturalDateTime(combined);
      const conv = getConversation(conversationId);
      if (conv && (parsed.date || parsed.time)) {
        touchConversation(conversationId, {
          state: {
            ...conv.state,
            preferredDate: parsed.date || conv.state.preferredDate,
            preferredTime: parsed.time || conv.state.preferredTime,
            facts: {
              ...(conv.state.facts || {}),
              preferredWhenRaw: parsed.raw || conv.state.facts?.preferredWhenRaw || "",
            },
          },
        });
      }
      return toolCheckAvailability(conversationId, {
        date: parsed.date || dateText,
        service: conv?.state.primaryService || conv?.state.service || "",
      });
    }
    case "book_appointment": {
      const date = String(args.date || "");
      const time = String(args.time || "");
      const key = `agent-book:${conversationId}:${date}:${time}`;
      return toolBookAppointment(conversationId, {
        date,
        time,
        idempotencyKey: key,
        userText,
      });
    }
    case "reschedule":
      return toolReschedule(conversationId, {
        date: String(args.date || ""),
        time: String(args.time || ""),
        userText,
      });
    case "prepare_cancel": {
      // prepare_cancel with a live pending + client "sí" routes to confirm (single execution).
      const scope = args.scope === "appointment" ? "appointment" : "request";
      return toolCancel(conversationId, scope, false, { userText, turnId });
    }
    case "confirm_cancel": {
      // Model boolean is ignored; server verifies pending auth + client text.
      const scope = args.scope === "appointment" ? "appointment" : "request";
      return toolCancel(conversationId, scope, true, { userText, turnId });
    }
    default:
      return { ok: false, tool: name, code: "unknown_tool", message: "Herramienta no permitida" };
  }
}

/** Exported for directed recovery tests after persist-then-reply-failure. */
export function recoveryReply(
  code: string,
  confirmed?: {
    leadId?: string;
    appointmentId?: string;
    appointmentWhen?: string;
    bookedOrRescheduled?: boolean;
    tools?: string[];
  },
): string {
  const bits: string[] = [];
  if (confirmed?.leadId) bits.push(`Tu solicitud ${confirmed.leadId} ya quedó registrada`);
  if (confirmed?.appointmentId && confirmed.appointmentWhen) {
    bits.push(
      confirmed.bookedOrRescheduled
        ? `la visita quedó en ${confirmed.appointmentWhen}`
        : `tienes visita en ${confirmed.appointmentWhen}`,
    );
  } else if (confirmed?.appointmentId) {
    bits.push(`la visita quedó reservada`);
  }
  const saved = bits.length ? `${bits.join(" y ")}. ` : "";
  // Operation already persisted: never ask to repeat book/reschedule.
  if (confirmed?.bookedOrRescheduled && confirmed.appointmentWhen) {
    return `${saved}Eso ya quedó guardado en sistema; no hace falta repetir la reserva. Si quieres, dime el siguiente paso.`;
  }
  if (code === "rounds_exhausted") {
    return `${saved}Avancé con lo confirmado en sistema, pero necesito un momento más para cerrar el detalle. ¿Sigues o prefieres que el equipo te contacte?`;
  }
  if (code === "turn_budget") {
    return `${saved}Este paso tomó más de lo esperado; lo ya guardado no se perdió. ¿Seguimos con otra consulta o prefieres el formulario?`;
  }
  if (code === "openai_isolated" || code === "openai_key_missing") {
    return `${saved}Ahora mismo no puedo completar la conversación inteligente. Puedes usar el formulario de contacto o continuar en un momento.`;
  }
  if (code.startsWith("openai_")) {
    return `${saved}Tuve un problema técnico al armar la respuesta. Lo ya guardado no se perdió; dime cómo seguimos.`;
  }
  return `${saved}No pude completar este mensaje ahora. Tus datos y turnos previos siguen guardados; dime cómo seguimos o usa el formulario de contacto.`;
}

/** Live visit from DB (lead) or state — same source of truth as requestCard.when. */
export function resolveLiveVisit(conversationId: string): {
  leadId: string;
  appointmentId: string;
  appointmentWhen: string;
  location: string;
  unit: string;
} | null {
  const conv = getConversation(conversationId);
  if (!conv) return null;
  const leadId = conv.state.activeLeadId || conv.leadPublicId || "";
  const fromLead = leadId ? getActiveAppointmentIdForLead(leadId) : "";
  const fromState = conv.state.appointmentId || "";
  for (const id of [fromLead, fromState].filter(Boolean)) {
    const appt = getAppointment(id);
    if (
      appt?.date &&
      appt?.startTime &&
      !/^(CANCELLED|COMPLETED)$/i.test(String(appt.status || ""))
    ) {
      // Heal state if DB has the live row but conversation lost appointmentId.
      if (conv.state.appointmentId !== id || conv.state.awaitingSlotSelection) {
        touchConversation(conversationId, {
          state: {
            ...conv.state,
            appointmentId: id,
            preferredDate: appt.date,
            preferredTime: appt.startTime,
            awaitingSlotSelection: false,
            offeredSlots: [],
            pendingSlot: null,
          },
        });
      }
      return {
        leadId,
        appointmentId: id,
        appointmentWhen: `${appt.date} ${appt.startTime}`,
        location: String(conv.state.location || "").trim(),
        unit: String(conv.state.facts?.unit || conv.state.facts?.apartment || "").trim(),
      };
    }
  }
  return null;
}

/** Exported for directed recovery tests. */
export function buildConfirmedRecovery(
  conversationId: string,
  toolsExecuted: Array<{ name: string; ok: boolean }>,
): {
  leadId?: string;
  appointmentId?: string;
  appointmentWhen?: string;
  bookedOrRescheduled?: boolean;
  tools: string[];
} {
  const conv = getConversation(conversationId);
  const okTools = toolsExecuted.filter((t) => t.ok).map((t) => t.name);
  const bookedTool = okTools.some((n) =>
    /^(book_appointment|reschedule|create_appointment|reschedule_appointment)$/i.test(n),
  );
  // Prefer DB live visit (requestCard source) — never preferredDate/Time alone.
  const live = resolveLiveVisit(conversationId);
  return {
    leadId: live?.leadId || conv?.state.activeLeadId || undefined,
    appointmentId: live?.appointmentId,
    appointmentWhen: live?.appointmentWhen,
    // If a live visit exists after this turn, never ask the client to book again.
    bookedOrRescheduled: Boolean(live?.appointmentWhen) && (bookedTool || Boolean(live)),
    tools: okTools,
  };
}

/** Align assistant copy with persisted visit; address edits must not re-open booking. */
export function reconcileReplyWithPersistedVisit(
  conversationId: string,
  userText: string,
  reply: string,
): string {
  const live = resolveLiveVisit(conversationId);
  if (!live?.appointmentWhen) return reply;
  const when = live.appointmentWhen;
  const locBits = [live.location, live.unit ? `apto ${live.unit}` : ""].filter(Boolean).join(", ");
  const asksRebook =
    /problema al (intentar )?reserv|confirma nuevamente|proceder con la reserva|no pude confirmar ese horario|ya no est[aá] disponible/i.test(
      reply,
    ) && !/ya (est[aá]|qued[oó]) (confirmad|reservad|guardad)/i.test(reply);
  const recoveryVague =
    /no pude completar este mensaje|tus datos y turnos previos siguen guardados/i.test(reply) &&
    !reply.includes(when);
  const locationFix = isLocationExplicitCorrection(userText);

  if (locationFix) {
    const prefix = locBits
      ? `Actualicé la dirección a ${locBits}. `
      : "Actualicé la dirección. ";
    return `${prefix}Tu visita sigue confirmada para ${when}. No hace falta volver a reservar.`;
  }
  if (asksRebook || recoveryVague) {
    return `Tu visita ya está confirmada para ${when}. Eso ya quedó guardado en sistema; no hace falta repetir la reserva. Si quieres, dime el siguiente paso.`;
  }
  return reply;
}

export async function runConciergeAgentTurn(input: {
  conversationId: string;
  turnId: string;
  userText: string;
  utm?: Record<string, string>;
  n8nExecutionId?: string;
}): Promise<TurnReplyPayload> {
  const { conversationId, turnId } = input;
  const userText = foldTypos(String(input.userText || "").trim());
  const budgetMs = TURN_BUDGET_MS();
  const deadline = Date.now() + budgetMs;
  const trace: AgentTurnTrace = {
    modelCalled: false,
    model: conciergeModel(),
    promptVersion: AGENT_PROMPT_VERSION,
    promptHash: "",
    providerRequestId: "",
    latencyMs: 0,
    promptTokens: 0,
    completionTokens: 0,
    toolsProposed: [],
    toolsExecuted: [],
  };

  const claimed = claimTurn(turnId, conversationId);
  if (!claimed.ok) {
    if (claimed.reason === "busy" && claimed.turn) {
      // Reconcile: wait briefly for in-flight owner; do not re-execute tools.
      const waitUntil = Date.now() + 8_000;
      while (Date.now() < waitUntil) {
        const t = getTurn(turnId);
        if (t?.status === "DONE" && t.replyJson) {
          try {
            return JSON.parse(t.replyJson) as TurnReplyPayload;
          } catch {
            break;
          }
        }
        await new Promise((r) => setTimeout(r, 250));
      }
      return {
        ok: false,
        reply: recoveryReply("busy"),
        turnId,
        status: "FAILED",
        error: "turn_busy",
        engine: "n8n",
        modelCalled: false,
      };
    }
    return {
      ok: false,
      reply: recoveryReply(claimed.reason === "superseded" ? "superseded" : "turn_mismatch"),
      turnId,
      status: "FAILED",
      error: claimed.reason,
      engine: "n8n",
      modelCalled: false,
    };
  }
  if (claimed.replay && claimed.turn.replyJson) {
    try {
      return JSON.parse(claimed.turn.replyJson) as TurnReplyPayload;
    } catch {
      /* fall through only if DONE payload corrupt — do not re-run mutating tools blindly */
      return {
        ok: false,
        reply: recoveryReply("replay_corrupt"),
        turnId,
        status: "DONE",
        error: "replay_corrupt",
        engine: "n8n",
        modelCalled: false,
      };
    }
  }

  const { prompt, hash } = buildAgentSystemPrompt();
  trace.promptHash = hash;

  const conv0 = getConversation(conversationId);
  if (!conv0) {
    updateTurn(turnId, { status: "FAILED", errorCode: "not_found", completed: true });
    return {
      ok: false,
      reply: recoveryReply("not_found"),
      turnId,
      status: "FAILED",
      error: "not_found",
      engine: "n8n",
      modelCalled: false,
    };
  }

  // Deterministic memory write BEFORE the model: packed facts + preferred when (typo-tolerant).
  let seeded = applyPackedExtraction(conv0.state, userText);
  const when = parseNaturalDateTime(userText);
  const facts: Record<string, string> = {
    ...(seeded.facts || {}),
    lastUserText: userText.slice(0, 500),
  };
  if (when.raw) facts.preferredWhenRaw = when.raw;
  if (when.date) seeded = { ...seeded, preferredDate: when.date };
  if (when.time) seeded = { ...seeded, preferredTime: when.time };
  const phoneHit = userText.match(/\b(?:\+?507[\s-]?)?\d{3,4}[\s-]?\d{4}\b/);
  if (phoneHit) {
    const phone = classifyPhone(phoneHit[0]);
    if (phone.status === "VALID") {
      seeded = { ...seeded, phone: phone.e164 || phoneHit[0], contactStatus: "VALID" };
    }
  }
  seeded = { ...seeded, facts };
  touchConversation(conversationId, { state: seeded });
  // Keep HS folio aligned when deterministic extraction corrects geo location / unit.
  const leadForSync = seeded.activeLeadId || "";
  if (
    leadForSync &&
    !leadForSync.startsWith("DRY-") &&
    (seeded.location !== conv0.state.location ||
      seeded.facts?.unit !== conv0.state.facts?.unit ||
      seeded.facts?.apartment !== conv0.state.facts?.apartment)
  ) {
    syncServiceRequestFromState(leadForSync, seeded, seeded.problem || userText, conversationId);
  }

  const ops = answerOperationsQuestion(userText);
  const convReady = getConversation(conversationId) || conv0;

  // recentMessages already includes the user row persisted by the coordinator — do not append again.
  const history = recentMessages(conversationId, 12).map((m) => ({
    role: (m.role === "assistant" ? "assistant" : "user") as "assistant" | "user",
    content: redact(m.body),
  }));
  const last = history[history.length - 1];
  const lastIsCurrentUser =
    last?.role === "user" &&
    (last.content === redact(userText) || foldTypos(last.content) === redact(userText));
  if (!lastIsCurrentUser && userText) {
    history.push({ role: "user", content: redact(userText) });
  }

  const messages: ChatMessage[] = [
    { role: "system", content: prompt },
    {
      role: "system",
      content: `ESTADO OPERATIVO (fuente de verdad; no inventes fuera de esto):\n${stateBlock(convReady.state)}\nDry-run leads: ${isConciergeDryRun()}\nBuild: ${CONCIERGE_BUILD_MARKER}`,
    },
  ];
  if (ops.handled && ops.reply) {
    messages.push({
      role: "system",
      content: `RESPUESTA OFICIAL APROBADA (parafrasea con naturalidad y retoma el trámite; no inventes otro significado):\n${ops.reply}`,
    });
  }
  if (when.date || when.time) {
    messages.push({
      role: "system",
      content: `PREFERENCIA DE AGENDA DETECTADA EN ESTE TURNO (ya guardada en estado): date=${when.date || "?"} time=${when.time || "?"} raw=${when.raw}. Si el cliente quiere visitar, llama check_availability con esa preferencia. No digas que está reservada hasta book_appointment ok:true.`,
    });
  }
  const readyForHs =
    convReady.state.contactStatus === "VALID" &&
    Boolean(convReady.state.location?.trim()) &&
    hasActionableNeed(convReady.state) &&
    !convReady.state.activeLeadId;
  if (readyForHs) {
    messages.push({
      role: "system",
      content:
        "DATOS SUFICIENTES PARA CREAR SOLICITUD HS (necesidad + contacto válido + zona). Debes llamar upsert_request en este turno. La notificación de nueva solicitud NO requiere cita. Después puedes check_availability si pidieron horario.",
    });
  }
  messages.push(...history);

  let finalText = "";
  let stopReason = "";
  try {
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      if (Date.now() >= deadline) {
        stopReason = "turn_budget";
        break;
      }
      updateTurn(turnId, { status: round === 0 ? "INTERPRETING" : "TOOLS" });
      const remaining = Math.max(3_000, deadline - Date.now());
      const perCall = Math.min(MODEL_TIMEOUT_MS, remaining);
      const result = await callOpenAi(messages, perCall);
      trace.modelCalled = true;
      trace.model = result.model;
      trace.providerRequestId = result.requestId || trace.providerRequestId;
      trace.latencyMs += result.latencyMs;
      trace.promptTokens += result.usage?.prompt_tokens || 0;
      trace.completionTokens += result.usage?.completion_tokens || 0;

      const toolCalls = result.message.tool_calls || [];
      if (!toolCalls.length) {
        finalText = String(result.message.content || "").trim();
        break;
      }

      messages.push({
        role: "assistant",
        content: result.message.content || "",
        tool_calls: toolCalls,
      });

      for (const call of toolCalls) {
        if (Date.now() >= deadline) {
          stopReason = "turn_budget";
          break;
        }
        const name = String(call.function?.name || "");
        trace.toolsProposed.push(name);
        let args: Record<string, unknown> = {};
        try {
          args = JSON.parse(call.function?.arguments || "{}") as Record<string, unknown>;
        } catch {
          args = {};
        }
        const executed = await executeAgentTool(
          conversationId,
          userText,
          turnId,
          name,
          args,
          input.utm,
        );
        trace.toolsExecuted.push({
          name,
          ok: executed.ok,
          code: executed.code,
        });
        const convN = getConversation(conversationId);
        const payload = {
          ok: executed.ok,
          code: executed.code || (executed.ok ? "ok" : "error"),
          message: executed.message || "",
          data: executed.data || {},
          persistedIds: executed.persistedIds || {},
          stateAfter: convN ? stateBlock(convN.state) : null,
        };
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify(payload).slice(0, 6000),
        });
      }
      // Lab: persist succeeded (book/reschedule) then fail reply generation mid-turn.
      if (
        isTestInjectionActive("REPLY_AFTER_PERSIST_FAILURE") &&
        trace.toolsExecuted.some(
          (t) =>
            t.ok &&
            /^(book_appointment|reschedule|create_appointment|reschedule_appointment)$/i.test(t.name),
        )
      ) {
        throw new Error("openai_reply_after_persist_failure");
      }
      if (stopReason === "turn_budget") break;
      if (round === MAX_ROUNDS - 1 && !finalText) stopReason = "rounds_exhausted";
    }
  } catch (error) {
    const code = error instanceof Error ? error.message.slice(0, 80) : "agent_error";
    trace.exception = code;
    logError("ConciergeAgentTurnFailed", {
      contentJobId: conversationId.slice(0, 8),
      stage: code,
    });
    const confirmed = buildConfirmedRecovery(conversationId, trace.toolsExecuted);
    let reply = recoveryReply(code, confirmed);
    reply = reconcileReplyWithPersistedVisit(conversationId, userText, reply);
    // If persist already succeeded, keep op result and record reply failure separately.
    const postPersist =
      Boolean(confirmed.appointmentId) ||
      trace.toolsExecuted.some(
        (t) =>
          t.ok &&
          /^(book_appointment|reschedule|create_appointment|reschedule_appointment|save_facts|upsert_lead)$/i.test(
            t.name,
          ),
      );
    if (postPersist) {
      const live = getConversation(conversationId);
      if (live) {
        touchConversation(conversationId, {
          state: {
            ...live.state,
            facts: {
              ...(live.state.facts || {}),
              lastPostPersistReplyError: code.slice(0, 120),
            },
          },
        });
      }
      logError("ConciergePostPersistReplyFailed", {
        contentJobId: conversationId.slice(0, 8),
        stage: code,
        phone: confirmed.appointmentId || "",
      });
    }
    const finalized = toolFinalizeTurn({
      conversationId,
      turnId,
      reply,
      n8nExecutionId: input.n8nExecutionId,
      kind: "AGENT_RECOVERY",
    });
    const conv = getConversation(conversationId);
    const session = conv ? buildSessionSnapshot(conv.state) : null;
    return {
      ok: Boolean(confirmed.leadId || confirmed.appointmentId),
      reply,
      turnId,
      status: finalized.ok ? "DONE" : "FAILED",
      engine: "n8n",
      modelCalled: trace.modelCalled,
      leadId: session?.leadBanner || confirmed.leadId || null,
      requestCard: (session?.requestCard as Record<string, unknown> | null) || null,
      error: code,
      agentTrace: sanitizeTrace(trace),
    } as TurnReplyPayload;
  }

  if (!finalText) {
    const confirmed = buildConfirmedRecovery(conversationId, trace.toolsExecuted);
    finalText = recoveryReply(stopReason || "rounds_exhausted", confirmed);
  }
  finalText = reconcileReplyWithPersistedVisit(conversationId, userText, finalText);

  // Soft LLM "confirm cancel?" without prepare_cancel leaves no pending auth.
  // Materialize prepare so the client's next "sí" executes once.
  {
    const prepOk = trace.toolsExecuted.some(
      (t) => (t.name === "prepare_cancel" || t.name === "cancel") && t.ok,
    );
    const softAsk =
      /(confirmas|confirma).*(cancel|cancelaci[oó]n)|(cancel|cancelaci[oó]n).*(responde|confirm)/i.test(
        finalText,
      ) && /s[ií]/i.test(finalText);
    const live = getConversation(conversationId);
    const hasPending = Boolean(live?.state.facts?.pendingCancelAuth);
    if (!prepOk && softAsk && !hasPending && !clientAffirmsCancellation(userText)) {
      const scope: "appointment" | "request" = /solo\s+la\s+(cita|visita)/i.test(
        `${userText} ${finalText}`,
      )
        ? "appointment"
        : "request";
      const prepared = await toolCancel(conversationId, scope, false, { userText, turnId });
      const reply = String((prepared.data as { reply?: string } | undefined)?.reply || "");
      if (prepared.ok && reply) {
        finalText = reply;
        trace.toolsExecuted.push({ name: "prepare_cancel", ok: true });
      }
    }
  }

  // Mixed "sí pero no canceles" / "todavía no": only rewrite when a cancel is pending.
  // Do not hijack unrelated phrases like "todavía no sé cuándo" (reschedule).
  {
    const live = getConversation(conversationId);
    const facts = { ...(live?.state.facts || {}) };
    const cancelPending = Boolean(
      facts.pendingCancelAuth ||
        /^(CANCEL_REQUEST|CANCEL_APPOINTMENT|CANCEL_ALL)$/i.test(String(facts.pendingConfirmation || "")),
    );
    if (cancelPending && clientDeniesCancellation(userText)) {
      delete facts.pendingCancelAuth;
      facts.pendingConfirmation = "";
      if (live) {
        touchConversation(conversationId, { state: { ...live.state, facts } });
      }
      finalText = buildPersistedCancelDenyReply(conversationId);
    }
  }
  const cancelToolOk = trace.toolsExecuted.some(
    (t) => (t.name === "confirm_cancel" || t.name === "cancel") && t.ok,
  );
  if (
    /\b(cita|solicitud|visita)\s+(ha\s+sido\s+)?cancelad/i.test(finalText) &&
    !cancelToolOk
  ) {
    finalText = buildPersistedCancelDenyReply(conversationId);
  }
  const liveBeforeFinalize = resolveLiveVisit(conversationId);
  if (
    /\b(visita|cita)\s+(qued[oó]|confirmad|reservad)/i.test(finalText) &&
    !liveBeforeFinalize
  ) {
    finalText =
      "Aún no tengo una visita reservada en el calendario. ¿Quieres que revise horarios disponibles?";
  }

  const finalized = toolFinalizeTurn({
    conversationId,
    turnId,
    reply: finalText,
    n8nExecutionId: input.n8nExecutionId,
    kind: "AGENT",
  });

  const turnAfter = getTurn(turnId);
  if (turnAfter?.replyJson) {
    try {
      const parsed = JSON.parse(turnAfter.replyJson) as Record<string, unknown>;
      parsed.modelCalled = trace.modelCalled;
      parsed.agentTrace = sanitizeTrace(trace);
      parsed.promptVersion = trace.promptVersion;
      parsed.promptHash = trace.promptHash;
      updateTurn(turnId, { replyJson: JSON.stringify(parsed), status: "DONE", completed: true });
    } catch {
      /* keep base */
    }
  }

  logInfo("CONCIERGE_AGENT_TURN", {
    contentJobId: conversationId.slice(0, 8),
    stage: trace.modelCalled ? "model" : "no_model",
    phone: String(trace.toolsExecuted.length),
  });

  // Always re-read state after tools/finalize — never return a stale requestCard.
  const convFresh = getConversation(conversationId);
  const session = convFresh ? buildSessionSnapshot(convFresh.state) : null;
  return {
    ok: Boolean(finalized.ok),
    reply: finalText,
    turnId,
    status: "DONE",
    engine: "n8n",
    modelCalled: trace.modelCalled,
    leadId: session?.leadBanner || convFresh?.state.activeLeadId || null,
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
    dryLead: isConciergeDryRun(),
    agentTrace: sanitizeTrace(trace),
    promptVersion: trace.promptVersion,
  } as TurnReplyPayload;
}

function sanitizeTrace(trace: AgentTurnTrace): Record<string, unknown> {
  return {
    modelCalled: trace.modelCalled,
    model: trace.model,
    promptVersion: trace.promptVersion,
    promptHash: trace.promptHash,
    providerRequestId: trace.providerRequestId ? `${trace.providerRequestId.slice(0, 12)}…` : "",
    latencyMs: trace.latencyMs,
    promptTokens: trace.promptTokens,
    completionTokens: trace.completionTokens,
    toolsProposed: trace.toolsProposed,
    toolsExecuted: trace.toolsExecuted,
    exception: trace.exception || "",
  };
}
