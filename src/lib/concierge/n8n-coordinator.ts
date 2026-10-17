/**
 * n8n-coordinated concierge turn runner.
 *
 * local  — in-process real agent (model + tools)
 * remote — POST turn reference to n8n webhook; n8n calls /api/internal/concierge/agent_turn
 *
 * Never holds a SQLite transaction across network/AI waits.
 */
import {
  conciergeN8nMode,
  conciergeN8nWebhookUrl,
  conciergeN8nAgentV4WebhookUrl,
  conciergeDesiredAgentVersion,
  conciergeInternalSecret,
  conciergeTurnTimeoutMs,
} from "@/lib/concierge-flags";
import { addMessage, addEvent } from "@/lib/concierge-store";
import {
  createTurn,
  updateTurn,
  pinConversationEngine,
  getConversationEngine,
  pinConversationAgentVersion,
  getConversationAgentVersion,
  shouldAcceptTurnResult,
  getTurn,
} from "@/lib/concierge/turn-store";
import type { TurnReplyPayload } from "@/lib/concierge/turn-protocol";
import { logInfo, logError } from "@/lib/log";

function formFallbackReply(turnId = "", code = "n8n_unavailable"): TurnReplyPayload {
  return {
    ok: false,
    reply:
      "No pude completar este mensaje con el coordinador ahora. Tus datos y turnos previos siguen guardados; no reinicié el trámite. Reintenta en un momento o usa el formulario de contacto.",
    turnId,
    status: "FAILED",
    contactUrl: "/contact",
    chips: [],
    processing: false,
    engine: "n8n",
    error: code,
    modelCalled: false,
  };
}

async function runLocalCoordinator(input: {
  conversationId: string;
  turnId: string;
  text: string;
  utm?: Record<string, string>;
}): Promise<TurnReplyPayload> {
  const { runConciergeAgentTurn } = await import("@/lib/concierge/agent-turn");
  return runConciergeAgentTurn({
    conversationId: input.conversationId,
    turnId: input.turnId,
    userText: input.text,
    utm: input.utm,
  });
}

function resolveRemoteWebhookUrl(conversationId: string): { url: string; agentVersion: "v2" | "v4" } {
  const pinned = getConversationAgentVersion(conversationId);
  const desired = pinned || conciergeDesiredAgentVersion();
  if (!pinned) {
    pinConversationAgentVersion(conversationId, desired);
  }
  const agentVersion = (getConversationAgentVersion(conversationId) || desired) as "v2" | "v4";
  if (agentVersion === "v4") {
    const v4 = conciergeN8nAgentV4WebhookUrl();
    if (v4) return { url: v4, agentVersion: "v4" };
  }
  return { url: conciergeN8nWebhookUrl(), agentVersion };
}

async function runRemoteCoordinator(input: {
  conversationId: string;
  turnId: string;
  messageId: string;
  text: string;
}): Promise<TurnReplyPayload> {
  const { url, agentVersion } = resolveRemoteWebhookUrl(input.conversationId);
  const secret = conciergeInternalSecret();
  // Remote mode: NEVER fall back to local coordinator — failures stay visible.
  if (!url || !secret) {
    logError("ConciergeN8nRemoteMisconfigured", { contentJobId: input.conversationId.slice(0, 8) });
    updateTurn(input.turnId, { status: "FAILED", errorCode: "remote_misconfigured", completed: true });
    return formFallbackReply(input.turnId, "remote_misconfigured");
  }
  logInfo("CONCIERGE_N8N_REMOTE", {
    contentJobId: input.conversationId.slice(0, 8),
    stage: agentVersion,
  });
  // Do NOT mark INTERPRETING here — claimTurn in agent_turn owns the atomic ACCEPTED→INTERPRETING
  // transition. Pre-marking made remote claims see "busy" and never finalize.
  let n8nExecutionId = "";
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-homestead-internal-secret": secret,
      },
      body: JSON.stringify({
        turnId: input.turnId,
        conversationId: input.conversationId,
        messageId: input.messageId,
        hasText: Boolean(input.text),
        textLength: input.text.length,
      }),
      // Agent loop may take longer than the old Switch path.
      signal: AbortSignal.timeout(Math.min(Math.max(conciergeTurnTimeoutMs(), 60000), 90000)),
    });
    if (!res.ok) {
      updateTurn(input.turnId, { status: "FAILED", errorCode: `webhook_${res.status}`, completed: true });
      return formFallbackReply(input.turnId, `webhook_${res.status}`);
    }
    const ack = (await res.json().catch(() => null)) as { executionId?: string; ok?: boolean } | null;
    n8nExecutionId = String(ack?.executionId || "");
  } catch {
    updateTurn(input.turnId, { status: "FAILED", errorCode: "webhook_unreachable", completed: true });
    return formFallbackReply(input.turnId, "webhook_unreachable");
  }

  const deadline = Date.now() + Math.max(conciergeTurnTimeoutMs(), 60000);
  while (Date.now() < deadline) {
    const turn = getTurn(input.turnId);
    if (!turn) break;
    if (turn.status === "DONE" && turn.replyJson) {
      if (!shouldAcceptTurnResult(input.turnId)) {
        updateTurn(input.turnId, { status: "SUPERSEDED", completed: true });
        return formFallbackReply(input.turnId, "superseded");
      }
      try {
        const parsed = JSON.parse(turn.replyJson) as TurnReplyPayload & {
          n8nExecutionId?: string;
        };
        if (n8nExecutionId && !parsed.n8nExecutionId) parsed.n8nExecutionId = n8nExecutionId;
        return parsed;
      } catch {
        break;
      }
    }
    if (turn.status === "FAILED" || turn.status === "TIMED_OUT") break;
    await new Promise((r) => setTimeout(r, 400));
  }
  // Connection/poll timeout ≠ backend stopped. Reconcile once more before marking TIMED_OUT.
  const late = getTurn(input.turnId);
  if (late?.status === "DONE" && late.replyJson) {
    try {
      return JSON.parse(late.replyJson) as TurnReplyPayload;
    } catch {
      /* fall through */
    }
  }
  if (late?.status === "DONE") {
    // Never downgrade DONE to TIMED_OUT.
    return {
      ...formFallbackReply(input.turnId, "ack_lost"),
      reply:
        "El turno ya terminó en servidor pero la respuesta no llegó a tiempo. Tus datos siguen; reenvía si no ves la última respuesta.",
      status: "DONE",
      turnId: input.turnId,
      processing: false,
    };
  }
  updateTurn(input.turnId, { status: "TIMED_OUT", errorCode: "turn_timeout", completed: true });
  return {
    ...formFallbackReply(input.turnId, "turn_timeout"),
    reply: "n8n no finalizó el turno a tiempo. Tus datos siguen guardados; puedes reenviar el mensaje o usar el formulario.",
    status: "TIMED_OUT",
    turnId: input.turnId,
    processing: false,
  };
}

export async function runConciergeN8nTurn(input: {
  conversationId: string;
  message: string;
  utm?: Record<string, string>;
  idempotencyKey?: string;
}): Promise<TurnReplyPayload> {
  const text = String(input.message || "").trim();
  if (!text) {
    return { ok: false, reply: "", turnId: "", status: "FAILED", error: "empty", modelCalled: false };
  }

  const pinned = getConversationEngine(input.conversationId);
  const pin = pinConversationEngine(input.conversationId, "n8n");
  if (!pin.ok && pinned === "legacy") {
    return {
      ok: false,
      reply: "Esta conversación ya está en el motor anterior. Abre un chat nuevo para usar el motor n8n.",
      turnId: "",
      status: "FAILED",
      error: "engine_pinned",
      engine: "legacy",
      modelCalled: false,
    };
  }

  // Pin agent workflow version once (v2 Switch path vs v4 agent path). Global engine=n8n alone is not enough.
  const agentPin = pinConversationAgentVersion(input.conversationId, conciergeDesiredAgentVersion());
  if (!agentPin.ok) {
    // Keep the conversation on its original agent version — do not force-cutover mid-thread.
    logInfo("CONCIERGE_AGENT_VERSION_PINNED", {
      contentJobId: input.conversationId.slice(0, 8),
      stage: agentPin.pinned,
    });
  }

  const turn = createTurn({
    conversationId: input.conversationId,
    userText: text,
    engine: "n8n",
    idempotencyKey: input.idempotencyKey || "",
  });

  if (turn.status === "DONE" && turn.replyJson) {
    try {
      return JSON.parse(turn.replyJson) as TurnReplyPayload;
    } catch {
      /* continue */
    }
  }
  // Idempotent replay of in-flight claim: if another worker already claimed, do not double-add user msg.
  if (turn.status !== "ACCEPTED" && turn.status !== "PERSISTING") {
    const existing = getTurn(turn.turnId);
    if (existing?.status === "DONE" && existing.replyJson) {
      try {
        return JSON.parse(existing.replyJson) as TurnReplyPayload;
      } catch {
        /* continue */
      }
    }
  }

  addMessage(input.conversationId, "user", text);
  addEvent(input.conversationId, "CHAT_MESSAGE");
  logInfo("CONCIERGE_N8N_TURN_START", {
    contentJobId: input.conversationId.slice(0, 8),
    stage: conciergeN8nMode(),
    phone: turn.turnId.slice(0, 8),
  });

  try {
    if (conciergeN8nMode() === "remote") {
      return await runRemoteCoordinator({
        conversationId: input.conversationId,
        turnId: turn.turnId,
        messageId: turn.messageId,
        text,
      });
    }
    updateTurn(turn.turnId, { status: "PERSISTING" });
    return await runLocalCoordinator({
      conversationId: input.conversationId,
      turnId: turn.turnId,
      text,
      utm: input.utm,
    });
  } catch (error) {
    logError("ConciergeN8nTurnFailed", {
      contentJobId: input.conversationId.slice(0, 8),
      stage: error instanceof Error ? `${error.name}:${error.message}`.slice(0, 120) : "error",
    });
    updateTurn(turn.turnId, {
      status: "FAILED",
      errorCode: "exception",
      completed: true,
    });
    return formFallbackReply();
  }
}
