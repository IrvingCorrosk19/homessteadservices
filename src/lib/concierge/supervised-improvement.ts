/**
 * Supervised improvement loop for Concierge.
 * Records sanitized incidents → proposed adjustments → regression hooks.
 * Never auto-mutates prices, permissions, contacts, or agent instructions.
 */
import { getHomesteadDb } from "@/lib/service-requests";

export type ImprovementKind =
  | "repeat_question"
  | "ignored_fact"
  | "operation_not_executed"
  | "false_confirmation"
  | "abandonment"
  | "tool_error"
  | "human_escalation"
  | "explicit_rating"
  | "contact_before_need"
  | "other";

export type ImprovementStatus = "open" | "proposed" | "regression_added" | "approved" | "rejected";

let ensured = false;

export function ensureImprovementSchema() {
  if (ensured) return;
  const db = getHomesteadDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS concierge_improvement_incidents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      conversation_id TEXT NOT NULL DEFAULT '',
      turn_id TEXT NOT NULL DEFAULT '',
      n8n_execution_id TEXT NOT NULL DEFAULT '',
      folio TEXT NOT NULL DEFAULT '',
      evidence_json TEXT NOT NULL DEFAULT '{}',
      proposal TEXT NOT NULL DEFAULT '',
      regression_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_concierge_improvement_kind
      ON concierge_improvement_incidents(kind, status);
  `);
  ensured = true;
}

function sanitizeEvidence(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v == null) continue;
    if (typeof v === "string") {
      // Redact phones / emails in free text.
      out[k] = v
        .replace(/\b\+?507[\s-]?\d{3,4}[\s-]?\d{4}\b/g, "[phone]")
        .replace(/\b6\d{7}\b/g, "[phone]")
        .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
        .slice(0, 800);
    } else if (typeof v === "number" || typeof v === "boolean") {
      out[k] = v;
    } else if (Array.isArray(v)) {
      out[k] = v.slice(0, 12).map((item) => (typeof item === "string" ? String(item).slice(0, 120) : item));
    } else if (typeof v === "object") {
      out[k] = sanitizeEvidence(v as Record<string, unknown>);
    }
  }
  return out;
}

export function recordImprovementIncident(input: {
  kind: ImprovementKind;
  conversationId?: string;
  turnId?: string;
  n8nExecutionId?: string;
  folio?: string;
  evidence: Record<string, unknown>;
  proposal?: string;
}): number {
  ensureImprovementSchema();
  const now = new Date().toISOString();
  const evidence = sanitizeEvidence(input.evidence);
  const result = getHomesteadDb()
    .prepare(
      `INSERT INTO concierge_improvement_incidents
        (kind, status, conversation_id, turn_id, n8n_execution_id, folio, evidence_json, proposal, created_at, updated_at)
       VALUES (?, 'open', ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.kind,
      input.conversationId || "",
      input.turnId || "",
      input.n8nExecutionId || "",
      input.folio || "",
      JSON.stringify(evidence),
      (input.proposal || "").slice(0, 2000),
      now,
      now,
    );
  return Number(result.lastInsertRowid);
}

export function proposeImprovement(id: number, proposal: string) {
  ensureImprovementSchema();
  getHomesteadDb()
    .prepare(
      `UPDATE concierge_improvement_incidents
       SET proposal = ?, status = 'proposed', updated_at = ? WHERE id = ?`,
    )
    .run(proposal.slice(0, 2000), new Date().toISOString(), id);
}

export function attachRegression(id: number, regressionId: string) {
  ensureImprovementSchema();
  getHomesteadDb()
    .prepare(
      `UPDATE concierge_improvement_incidents
       SET regression_id = ?, status = 'regression_added', updated_at = ? WHERE id = ?`,
    )
    .run(regressionId.slice(0, 120), new Date().toISOString(), id);
}

export function setImprovementStatus(id: number, status: ImprovementStatus) {
  ensureImprovementSchema();
  getHomesteadDb()
    .prepare(`UPDATE concierge_improvement_incidents SET status = ?, updated_at = ? WHERE id = ?`)
    .run(status, new Date().toISOString(), id);
}

/** Detect contact-before-need from a compose branch (for supervised logging). */
export function maybeLogContactBeforeNeed(input: {
  branch: string;
  conversationId?: string;
  turnId?: string;
  lastUserText?: string;
  hasNeed: boolean;
}) {
  if (input.hasNeed) return;
  if (!/ask_phone|soft_phone|phone_with_purpose|completar el registro/i.test(input.branch + (input.lastUserText || ""))) {
    return;
  }
  recordImprovementIncident({
    kind: "contact_before_need",
    conversationId: input.conversationId,
    turnId: input.turnId,
    evidence: {
      branch: input.branch,
      lastUserText: (input.lastUserText || "").slice(0, 200),
    },
    proposal:
      "No pedir teléfono hasta que exista necesidad accionable (servicio o problema). Preferir GREET / ask_need_before_contact.",
  });
}
