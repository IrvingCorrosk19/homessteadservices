export function conciergeModel() {
  return process.env.OPENAI_CONCIERGE_MODEL?.trim() || process.env.OPENAI_TEXT_MODEL?.trim() || "gpt-4o";
}

export function conciergeApiKey() {
  return process.env.OPENAI_API_KEY?.trim() || "";
}

export function isConciergeEnabled() {
  return process.env.AI_CONCIERGE_ENABLED !== "false";
}

export function isConciergeDryRun() {
  const value = process.env.AI_CONCIERGE_DRY_RUN;
  if (value === undefined) return true;
  return value !== "false";
}

/** Conversation engine: legacy (in-process conciergeTurn) or n8n-coordinated. */
export type ConciergeEngine = "legacy" | "n8n";

export function conciergeEngine(): ConciergeEngine {
  const raw = (process.env.AI_CONCIERGE_ENGINE || "legacy").trim().toLowerCase();
  return raw === "n8n" ? "n8n" : "legacy";
}

/**
 * How the n8n engine runs tools:
 * - local: in-process coordinator (isolated / no remote n8n)
 * - remote: webhook to n8n, tools via /api/internal/concierge/*
 */
export type ConciergeN8nMode = "local" | "remote";

export function conciergeN8nMode(): ConciergeN8nMode {
  const raw = (process.env.AI_CONCIERGE_N8N_MODE || "local").trim().toLowerCase();
  return raw === "remote" ? "remote" : "local";
}

export function conciergeInternalSecret() {
  return process.env.CONCIERGE_INTERNAL_SECRET?.trim() || "";
}

export function conciergeN8nWebhookUrl() {
  return process.env.N8N_CONCIERGE_TURN_WEBHOOK_URL?.trim() || "";
}

/**
 * Canary / v4 agent webhook — distinct path from v2 Switch.
 * Prefer this when conversation is pinned to agent_version=v4.
 */
export function conciergeN8nAgentV4WebhookUrl() {
  return (
    process.env.N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL?.trim() ||
    process.env.N8N_CONCIERGE_TURN_V4_WEBHOOK_URL?.trim() ||
    ""
  );
}

/** Desired agent workflow version for new n8n conversations (v2 Switch vs v4 agent). */
export function conciergeDesiredAgentVersion(): "v2" | "v4" {
  const raw = (process.env.AI_CONCIERGE_AGENT_VERSION || "v4").trim().toLowerCase();
  return raw === "v2" ? "v2" : "v4";
}

export function conciergeTurnTimeoutMs() {
  const n = Number(process.env.AI_CONCIERGE_TURN_TIMEOUT_MS || "45000");
  return Number.isFinite(n) && n >= 5000 ? n : 45000;
}

/**
 * When true, concierge agent may call OpenAI even if HOMESTEAD_CONTROL_ISOLATED=true.
 * Required for isolated agent tests with a real model; keep false for Content/Control sims.
 */
export function conciergeRealModelAllowed() {
  return (
    process.env.AI_CONCIERGE_REAL_MODEL === "true" ||
    process.env.AI_CONCIERGE_ALLOW_REAL_OPENAI === "true"
  );
}
