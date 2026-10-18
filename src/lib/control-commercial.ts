/**
 * Control commercial layer — thin wrapper over revenue_* tables.
 * Commercial stage is independent of appointment status, job execution, and payment.
 */
import { randomBytes } from "crypto";
import { getHomesteadDb } from "@/lib/service-requests";
import {
  addRevenueEvent,
  createQuoteDraft,
  getLead,
  ingestCanonicalLead,
  scheduleFollowUp,
  setPipeline,
} from "@/lib/revenue-store";
import { revenueConfig, type PipelineStage } from "@/lib/revenue-score";

function writeCommercialAudit(input: {
  publicId: string;
  action: string;
  actor: string;
  reasonCategory?: string;
  reasonPublic?: string;
  internalNote?: string;
}) {
  getHomesteadDb()
    .prepare(
      `INSERT INTO service_request_audit
        (public_id, action, actor, previous_status, new_status, reason_category, reason_public, internal_note, customer_message, detail_json, created_at)
       VALUES (?, ?, ?, '', '', ?, ?, ?, '', '', ?)`,
    )
    .run(
      input.publicId,
      input.action,
      input.actor.slice(0, 120),
      input.reasonCategory || "",
      input.reasonPublic || "",
      input.internalNote || "",
      nowIso(),
    );
}

export const COMMERCIAL_STAGES = ["NEW", "CONTACTED", "QUOTED", "ACCEPTED", "LOST"] as const;
export type CommercialStage = (typeof COMMERCIAL_STAGES)[number];

export const CONTACT_RESULTS = [
  "REACHED",
  "NO_ANSWER",
  "LEFT_MESSAGE",
  "WRONG_NUMBER",
  "CALLBACK_REQUESTED",
] as const;
export type ContactResult = (typeof CONTACT_RESULTS)[number];

export const CONTACT_CHANNELS = ["WHATSAPP", "PHONE", "OTHER"] as const;

export const LOST_REASONS = [
  "PRICE",
  "NO_RESPONSE",
  "OUT_OF_COVERAGE",
  "CUSTOMER_WITHDREW",
  "OTHER",
] as const;

export const NEXT_ACTIONS = [
  "CALL_BACK",
  "SEND_QUOTE",
  "WAIT_CUSTOMER",
  "SITE_VISIT",
  "CLOSE_LOST",
  "NO_ACTION",
] as const;

const ORIGIN_LABELS: Record<string, string> = {
  FACEBOOK: "Facebook",
  INSTAGRAM: "Instagram",
  WHATSAPP: "WhatsApp",
  WEBSITE_FORM: "Sitio web",
  WEBSITE_AI_CHAT: "Sitio web",
  WEBSITE: "Sitio web",
  REFERRAL: "Referido",
  ADMIN: "Admin",
  UNKNOWN: "Origen desconocido",
};

function nowIso() {
  return new Date().toISOString();
}

function panamaDayStartIso(d = new Date()) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Panama",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const day = fmt.format(d);
  // Approximate Panama offset -05:00 (no DST).
  return `${day}T00:00:00.000-05:00`;
}

function panamaDayEndIso(d = new Date()) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Panama",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const day = fmt.format(d);
  return `${day}T23:59:59.999-05:00`;
}

export function ensureCommercialSchema() {
  const db = getHomesteadDb();
  const leadCols = db.prepare("PRAGMA table_info(revenue_leads)").all() as Array<{ name: string }>;
  const have = new Set(leadCols.map((c) => c.name));
  const addLead = (name: string, ddl: string) => {
    if (!have.has(name)) db.exec(`ALTER TABLE revenue_leads ADD COLUMN ${ddl}`);
  };
  addLead("commercial_stage", "commercial_stage TEXT NOT NULL DEFAULT ''");
  addLead("commercial_owner", "commercial_owner TEXT NOT NULL DEFAULT ''");
  addLead("last_contact_at", "last_contact_at TEXT");
  addLead("last_contact_channel", "last_contact_channel TEXT NOT NULL DEFAULT ''");
  addLead("last_contact_result", "last_contact_result TEXT NOT NULL DEFAULT ''");
  addLead("last_contact_note", "last_contact_note TEXT NOT NULL DEFAULT ''");
  addLead("commercial_next_action", "commercial_next_action TEXT NOT NULL DEFAULT ''");

  const quoteCols = db.prepare("PRAGMA table_info(revenue_quotes)").all() as Array<{ name: string }>;
  const qHave = new Set(quoteCols.map((c) => c.name));
  const addQuote = (name: string, ddl: string) => {
    if (!qHave.has(name)) db.exec(`ALTER TABLE revenue_quotes ADD COLUMN ${ddl}`);
  };
  addQuote("scope_text", "scope_text TEXT NOT NULL DEFAULT ''");
  addQuote("exclusions_text", "exclusions_text TEXT NOT NULL DEFAULT ''");
  addQuote("tax_rate", "tax_rate REAL");
  addQuote("tax_label", "tax_label TEXT NOT NULL DEFAULT ''");
  addQuote("accepted_by", "accepted_by TEXT NOT NULL DEFAULT ''");
  addQuote("rejected_reason", "rejected_reason TEXT NOT NULL DEFAULT ''");
  addQuote("sent_by", "sent_by TEXT NOT NULL DEFAULT ''");
  addQuote("parent_quote_id", "parent_quote_id TEXT NOT NULL DEFAULT ''");
  addQuote("immutable", "immutable INTEGER NOT NULL DEFAULT 0");

  db.exec(`
    CREATE TABLE IF NOT EXISTS revenue_contact_log (
      contact_id TEXT PRIMARY KEY,
      lead_id TEXT NOT NULL,
      channel TEXT NOT NULL,
      result TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      actor TEXT NOT NULL DEFAULT '',
      idempotency_key TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_rev_contact_idem
      ON revenue_contact_log (lead_id, idempotency_key)
      WHERE idempotency_key != '';
    CREATE INDEX IF NOT EXISTS idx_rev_contact_lead ON revenue_contact_log (lead_id, created_at DESC);
  `);
}

function inferCommercialStage(pipeline: string, quoteStatus: string): CommercialStage {
  if (["LOST", "NO_RESPONSE", "NOT_QUALIFIED", "CANCELLED"].includes(pipeline)) return "LOST";
  if (quoteStatus === "ACCEPTED") return "ACCEPTED";
  if (quoteStatus === "SENT" || quoteStatus === "REJECTED" || ["QUOTE_SENT", "NEGOTIATION", "QUOTE_PREPARATION"].includes(pipeline)) {
    return "QUOTED";
  }
  if (["CONTACTED", "SITE_VISIT_NEEDED", "SCHEDULED", "JOB_IN_PROGRESS", "JOB_COMPLETED", "WON"].includes(pipeline)) {
    // SCHEDULED/WON are ops outcomes — commercially at least contacted; WON with accepted quote → ACCEPTED above
    if (pipeline === "WON" || pipeline === "JOB_COMPLETED") return "ACCEPTED";
    return pipeline === "CONTACTED" || pipeline === "SITE_VISIT_NEEDED" ? "CONTACTED" : "CONTACTED";
  }
  return "NEW";
}

export function resolveOriginLabel(source: string, utmJson: string): { originKey: string; originLabel: string } {
  let utm: Record<string, string> = {};
  try {
    utm = JSON.parse(utmJson || "{}") as Record<string, string>;
  } catch {
    utm = {};
  }
  const utmSource = String(utm.utm_source || utm.source || "").toLowerCase();
  const src = String(source || "").toUpperCase();
  let key = "UNKNOWN";
  if (utmSource.includes("facebook") || utmSource === "fb" || src.includes("FACEBOOK")) key = "FACEBOOK";
  else if (utmSource.includes("instagram") || utmSource === "ig" || src.includes("INSTAGRAM")) key = "INSTAGRAM";
  else if (utmSource.includes("whatsapp") || utmSource === "wa" || src.includes("WHATSAPP")) key = "WHATSAPP";
  else if (src.includes("REFERRAL") || utmSource.includes("refer")) key = "REFERRAL";
  else if (src.includes("WEBSITE") || utmSource.includes("web") || utmSource.includes("google")) key = "WEBSITE";
  else if (src && src !== "UNKNOWN") key = src.startsWith("WEBSITE") ? "WEBSITE" : "UNKNOWN";
  return { originKey: key, originLabel: ORIGIN_LABELS[key] || ORIGIN_LABELS.UNKNOWN };
}

export function ensureLeadForRequest(requestId: string) {
  ensureCommercialSchema();
  const row = getHomesteadDb()
    .prepare(
      `SELECT public_id, name, phone, email, service, message, photos_json, status, utm_json, hs_ref, is_test
       FROM service_requests WHERE public_id = ?`,
    )
    .get(requestId) as
    | {
        public_id: string;
        name: string;
        phone: string;
        email: string;
        service: string;
        message: string;
        photos_json: string;
        status: string;
        utm_json: string;
        hs_ref: string;
        is_test: number;
      }
    | undefined;
  if (!row) return null;
  let utm: Record<string, string> = {};
  try {
    const parsed = JSON.parse(row.utm_json || "{}") as Record<string, unknown>;
    utm = Object.fromEntries(
      Object.entries(parsed).map(([k, v]) => [k, v == null ? "" : String(v)]),
    );
  } catch {
    utm = {};
  }
  const photos = JSON.parse(row.photos_json || "[]") as unknown[];
  const source =
    row.message.includes("[Asistente web") ? "WEBSITE_AI_CHAT" : row.hs_ref ? "WEBSITE_FORM" : "WEBSITE_FORM";
  ingestCanonicalLead({
    leadId: row.public_id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    service: row.service,
    problem: row.message,
    photoCount: photos.length,
    source,
    utm,
    inboxStatus: row.status,
    isTest: Boolean(row.is_test),
    skipFollowUp: true,
  });
  return getLead(requestId);
}

function quoteRow(quoteId: string) {
  return getHomesteadDb()
    .prepare("SELECT * FROM revenue_quotes WHERE quote_id = ?")
    .get(quoteId) as Record<string, unknown> | undefined;
}

function serializeQuote(row: Record<string, unknown>) {
  let items: unknown[] = [];
  try {
    items = JSON.parse(String(row.items_json || "[]")) as unknown[];
  } catch {
    items = [];
  }
  const status = String(row.status || "DRAFT");
  const validUntil = row.valid_until ? String(row.valid_until) : null;
  let effectiveStatus = status;
  if (status === "SENT" && validUntil && Date.parse(validUntil) < Date.now()) {
    effectiveStatus = "EXPIRED";
  }
  return {
    quoteId: String(row.quote_id),
    quoteNumber: String(row.quote_number),
    leadId: String(row.lead_id),
    version: Number(row.version || 1),
    status: effectiveStatus,
    storedStatus: status,
    pricingStatus: String(row.pricing_status || ""),
    currency: String(row.currency || "PAB"),
    items,
    subtotal: row.subtotal == null ? null : Number(row.subtotal),
    discount: row.discount == null ? null : Number(row.discount),
    tax: row.tax == null ? null : Number(row.tax),
    taxRate: row.tax_rate == null ? null : Number(row.tax_rate),
    taxLabel: String(row.tax_label || ""),
    total: row.total == null ? null : Number(row.total),
    scopeText: String(row.scope_text || row.notes || ""),
    exclusionsText: String(row.exclusions_text || ""),
    terms: String(row.terms || ""),
    notes: String(row.notes || ""),
    validUntil,
    sentAt: row.sent_at ? String(row.sent_at) : null,
    sentBy: String(row.sent_by || ""),
    acceptedAt: row.accepted_at ? String(row.accepted_at) : null,
    acceptedBy: String(row.accepted_by || ""),
    rejectedAt: row.rejected_at ? String(row.rejected_at) : null,
    rejectedReason: String(row.rejected_reason || ""),
    parentQuoteId: String(row.parent_quote_id || ""),
    immutable: Boolean(row.immutable) || status === "SENT" || status === "ACCEPTED" || status === "REJECTED",
    createdAt: String(row.created_at || ""),
    disclaimer: "Documento comercial interno. No es factura fiscal.",
  };
}

export function getCommercialSnapshot(requestId: string) {
  ensureCommercialSchema();
  const lead = ensureLeadForRequest(requestId);
  if (!lead) return null;

  const raw = getHomesteadDb()
    .prepare(
      `SELECT commercial_stage, commercial_owner, last_contact_at, last_contact_channel, last_contact_result,
              last_contact_note, commercial_next_action, next_follow_up_at, next_action, lost_reason,
              quote_id, pipeline_stage, source, utm_json
       FROM revenue_leads WHERE lead_id = ?`,
    )
    .get(requestId) as
    | {
        commercial_stage: string;
        commercial_owner: string;
        last_contact_at: string | null;
        last_contact_channel: string;
        last_contact_result: string;
        last_contact_note: string;
        commercial_next_action: string;
        next_follow_up_at: string | null;
        next_action: string;
        lost_reason: string;
        quote_id: string;
        pipeline_stage: string;
        source: string;
        utm_json: string;
      }
    | undefined;

  if (!raw) return null;

  let quoteStatus = "";
  let quote: ReturnType<typeof serializeQuote> | null = null;
  if (raw.quote_id) {
    const q = quoteRow(raw.quote_id);
    if (q) {
      quote = serializeQuote(q);
      quoteStatus = quote.storedStatus;
    }
  }

  let stage = (raw.commercial_stage || "").toUpperCase() as CommercialStage;
  if (!COMMERCIAL_STAGES.includes(stage)) {
    stage = inferCommercialStage(raw.pipeline_stage, quoteStatus);
  }

  const origin = resolveOriginLabel(raw.source, raw.utm_json);
  const contacts = getHomesteadDb()
    .prepare(
      `SELECT contact_id, channel, result, note, actor, created_at
       FROM revenue_contact_log WHERE lead_id = ? ORDER BY created_at DESC LIMIT 20`,
    )
    .all(requestId) as Array<{
    contact_id: string;
    channel: string;
    result: string;
    note: string;
    actor: string;
    created_at: string;
  }>;

  const nextFollow = raw.next_follow_up_at;
  const now = Date.now();
  let followUpState: "none" | "upcoming" | "today" | "overdue" = "none";
  if (nextFollow) {
    const t = Date.parse(nextFollow);
    if (!Number.isNaN(t)) {
      const start = Date.parse(panamaDayStartIso());
      const end = Date.parse(panamaDayEndIso());
      if (t < start) followUpState = "overdue";
      else if (t <= end) followUpState = "today";
      else followUpState = "upcoming";
    }
  }

  return {
    requestId,
    commercialStage: stage,
    commercialStageLabel: commercialStageLabel(stage),
    owner: raw.commercial_owner || "",
    pipelineStage: raw.pipeline_stage,
    lastContactAt: raw.last_contact_at,
    lastContactChannel: raw.last_contact_channel,
    lastContactResult: raw.last_contact_result,
    lastContactNote: raw.last_contact_note,
    nextAction: raw.commercial_next_action || raw.next_action || "",
    nextFollowUpAt: nextFollow,
    followUpState,
    lostReason: raw.lost_reason || "",
    originKey: origin.originKey,
    originLabel: origin.originLabel,
    quote,
    contacts: contacts.map((c) => ({
      contactId: c.contact_id,
      channel: c.channel,
      result: c.result,
      note: c.note,
      actor: c.actor,
      at: c.created_at,
    })),
    notes: {
      openingWhatsAppIsNotContact: true,
      openingDialerIsNotContact: true,
      appointmentIsNotAcceptance: true,
      acceptanceIsNotPayment: true,
    },
  };
}

export function commercialStageLabel(stage: CommercialStage) {
  switch (stage) {
    case "NEW":
      return "Nueva";
    case "CONTACTED":
      return "Contactada";
    case "QUOTED":
      return "Cotizada";
    case "ACCEPTED":
      return "Aceptada";
    case "LOST":
      return "Perdida";
    default:
      return stage;
  }
}

export function setCommercialStage(
  requestId: string,
  stage: CommercialStage,
  actor: string,
  opts?: { lostReason?: string; owner?: string },
) {
  ensureCommercialSchema();
  if (!ensureLeadForRequest(requestId)) return { ok: false as const, error: "not_found" };
  if (!COMMERCIAL_STAGES.includes(stage)) return { ok: false as const, error: "invalid_stage" };
  if (stage === "LOST") {
    const reason = String(opts?.lostReason || "").toUpperCase();
    if (!LOST_REASONS.includes(reason as (typeof LOST_REASONS)[number])) {
      return { ok: false as const, error: "lost_reason_required" };
    }
  }
  const db = getHomesteadDb();
  db.prepare(
    `UPDATE revenue_leads SET commercial_stage = ?, lost_reason = CASE WHEN ? = 'LOST' THEN ? ELSE lost_reason END,
      commercial_owner = CASE WHEN ? != '' THEN ? ELSE commercial_owner END,
      updated_at = ? WHERE lead_id = ?`,
  ).run(stage, stage, opts?.lostReason || "", opts?.owner || "", opts?.owner || "", nowIso(), requestId);

  // Soft-sync ops pipeline without conflating appointment/job.
  if (stage === "CONTACTED") {
    const lead = getLead(requestId);
    if (lead && (lead.stage === "NEW" || lead.stage === "QUALIFIED")) setPipeline(requestId, "CONTACTED");
  }
  if (stage === "LOST") {
    setPipeline(requestId, "LOST", { lostReason: opts?.lostReason });
  }

  addRevenueEvent(requestId, `COMMERCIAL_STAGE_${stage}`);
  writeCommercialAudit({
    publicId: requestId,
    action: "COMMERCIAL_STAGE_SET",
    actor,
    reasonCategory: stage === "LOST" ? opts?.lostReason || "" : "",
    reasonPublic: `Etapa comercial: ${commercialStageLabel(stage)}`,
    internalNote: stage === "LOST" ? `Motivo: ${opts?.lostReason || ""}` : "",
  });
  return { ok: true as const, commercial: getCommercialSnapshot(requestId) };
}

export function recordContact(input: {
  requestId: string;
  channel: string;
  result: string;
  note?: string;
  actor: string;
  idempotencyKey?: string;
  nextAction?: string;
  nextFollowUpAt?: string | null;
}) {
  ensureCommercialSchema();
  if (!ensureLeadForRequest(input.requestId)) return { ok: false as const, error: "not_found" };
  const channel = String(input.channel || "").toUpperCase();
  const result = String(input.result || "").toUpperCase();
  if (!CONTACT_CHANNELS.includes(channel as (typeof CONTACT_CHANNELS)[number])) {
    return { ok: false as const, error: "invalid_channel" };
  }
  if (!CONTACT_RESULTS.includes(result as ContactResult)) {
    return { ok: false as const, error: "invalid_result" };
  }
  const idem = String(input.idempotencyKey || "").slice(0, 80);
  if (idem) {
    const existing = getHomesteadDb()
      .prepare("SELECT contact_id FROM revenue_contact_log WHERE lead_id = ? AND idempotency_key = ?")
      .get(input.requestId, idem) as { contact_id: string } | undefined;
    if (existing) {
      return { ok: true as const, already: true, commercial: getCommercialSnapshot(input.requestId) };
    }
  }
  const contactId = `RC-${randomBytes(8).toString("hex")}`;
  const at = nowIso();
  getHomesteadDb()
    .prepare(
      `INSERT INTO revenue_contact_log
        (contact_id, lead_id, channel, result, note, actor, idempotency_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(contactId, input.requestId, channel, result, String(input.note || "").slice(0, 500), input.actor, idem, at);

  const nextAction = String(input.nextAction || "").toUpperCase();
  getHomesteadDb()
    .prepare(
      `UPDATE revenue_leads SET
         last_contact_at = ?, last_contact_channel = ?, last_contact_result = ?, last_contact_note = ?,
         commercial_stage = CASE WHEN commercial_stage IN ('','NEW') THEN 'CONTACTED' ELSE commercial_stage END,
         commercial_next_action = CASE WHEN ? != '' THEN ? ELSE commercial_next_action END,
         next_follow_up_at = CASE WHEN ? IS NOT NULL THEN ? ELSE next_follow_up_at END,
         updated_at = ?
       WHERE lead_id = ?`,
    )
    .run(
      at,
      channel,
      result,
      String(input.note || "").slice(0, 500),
      nextAction,
      nextAction,
      input.nextFollowUpAt === undefined ? null : input.nextFollowUpAt,
      input.nextFollowUpAt === undefined ? null : input.nextFollowUpAt,
      at,
      input.requestId,
    );

  const lead = getLead(input.requestId);
  if (lead && (lead.stage === "NEW" || lead.stage === "QUALIFIED")) setPipeline(input.requestId, "CONTACTED");

  if (input.nextFollowUpAt) {
    scheduleFollowUp(
      input.requestId,
      "CONTROL_FOLLOWUP",
      input.nextFollowUpAt,
      String(input.note || "Seguimiento comercial Control"),
    );
  }

  addRevenueEvent(input.requestId, `CONTACT_${channel}_${result}`);
  writeCommercialAudit({
    publicId: input.requestId,
    action: "COMMERCIAL_CONTACT_LOGGED",
    actor: input.actor,
    reasonPublic: `Contacto ${channel}: ${result}`,
    internalNote: String(input.note || ""),
  });
  return { ok: true as const, already: false, contactId, commercial: getCommercialSnapshot(input.requestId) };
}

export function setFollowUp(input: {
  requestId: string;
  nextFollowUpAt: string | null;
  nextAction?: string;
  actor: string;
  complete?: boolean;
}) {
  ensureCommercialSchema();
  if (!ensureLeadForRequest(input.requestId)) return { ok: false as const, error: "not_found" };
  const nextAction = String(input.nextAction || "").toUpperCase();
  getHomesteadDb()
    .prepare(
      `UPDATE revenue_leads SET
         next_follow_up_at = ?,
         commercial_next_action = CASE WHEN ? != '' THEN ? ELSE commercial_next_action END,
         updated_at = ?
       WHERE lead_id = ?`,
    )
    .run(input.nextFollowUpAt, nextAction, nextAction, nowIso(), input.requestId);

  if (input.complete) {
    getHomesteadDb()
      .prepare(
        `UPDATE revenue_followups SET status = 'DONE', completed_at = ?
         WHERE lead_id = ? AND status = 'PENDING' AND reason = 'CONTROL_FOLLOWUP'`,
      )
      .run(nowIso(), input.requestId);
  } else if (input.nextFollowUpAt) {
    scheduleFollowUp(input.requestId, "CONTROL_FOLLOWUP", input.nextFollowUpAt, "Seguimiento comercial Control");
  }

  writeCommercialAudit({
    publicId: input.requestId,
    action: input.complete ? "COMMERCIAL_FOLLOWUP_DONE" : "COMMERCIAL_FOLLOWUP_SET",
    actor: input.actor,
    reasonPublic: input.nextFollowUpAt ? `Próximo seguimiento: ${input.nextFollowUpAt}` : "Seguimiento cerrado",
  });
  return { ok: true as const, commercial: getCommercialSnapshot(input.requestId) };
}

export type QuoteLineInput = {
  description: string;
  quantity: number;
  unitPrice: number;
};

export function computeQuoteTotals(input: {
  items: QuoteLineInput[];
  discount?: number;
  taxRate?: number | null;
}) {
  const items = input.items.map((it) => {
    const quantity = Math.round(Number(it.quantity) * 1000) / 1000;
    const unitPrice = Math.round(Number(it.unitPrice) * 100) / 100;
    const lineTotal = Math.round(quantity * unitPrice * 100) / 100;
    return {
      description: String(it.description || "").slice(0, 200),
      quantity,
      unitPrice,
      lineTotal,
    };
  });
  if (!items.length || items.some((i) => !i.description || i.quantity <= 0 || i.unitPrice < 0)) {
    return { ok: false as const, error: "invalid_items" };
  }
  const subtotal = Math.round(items.reduce((s, i) => s + i.lineTotal, 0) * 100) / 100;
  const discount = Math.round(Math.max(0, Number(input.discount || 0)) * 100) / 100;
  if (discount > subtotal) return { ok: false as const, error: "discount_exceeds_subtotal" };
  const taxable = Math.round((subtotal - discount) * 100) / 100;
  const taxRate = input.taxRate == null || Number.isNaN(Number(input.taxRate)) ? null : Number(input.taxRate);
  if (taxRate != null && (taxRate < 0 || taxRate > 1)) return { ok: false as const, error: "invalid_tax_rate" };
  const tax = taxRate == null ? 0 : Math.round(taxable * taxRate * 100) / 100;
  const total = Math.round((taxable + tax) * 100) / 100;
  return { ok: true as const, items, subtotal, discount, tax, taxRate, total };
}

export function saveQuoteDraft(input: {
  requestId: string;
  actor: string;
  items: QuoteLineInput[];
  discount?: number;
  taxRate?: number | null;
  taxLabel?: string;
  scopeText?: string;
  exclusionsText?: string;
  terms?: string;
  validUntil?: string | null;
  currency?: string;
}) {
  ensureCommercialSchema();
  if (!ensureLeadForRequest(input.requestId)) return { ok: false as const, error: "not_found" };
  const totals = computeQuoteTotals({
    items: input.items,
    discount: input.discount,
    taxRate: input.taxRate,
  });
  if (!totals.ok) return totals;

  const lead = getLead(input.requestId)!;
  let quoteId = lead.quoteId;
  if (quoteId) {
    const existing = quoteRow(quoteId);
    if (existing && (String(existing.status) !== "DRAFT" || Boolean(existing.immutable))) {
      const baseNumber = String(existing.quote_number).replace(/-v\d+$/i, "");
      const newVersion = Number(existing.version || 1) + 1;
      const newId = `${baseNumber}-v${newVersion}`;
      getHomesteadDb()
        .prepare(
          `INSERT INTO revenue_quotes
            (quote_id, quote_number, lead_id, customer_id, created_at, valid_until, items_json, status, pricing_status,
             notes, version, parent_quote_id, scope_text, exclusions_text, currency)
           VALUES (?, ?, ?, ?, ?, ?, '[]', 'DRAFT', 'NEEDS_MANUAL_PRICING', '', ?, ?, '', '', ?)`,
        )
        .run(
          newId,
          newId,
          input.requestId,
          lead.customerId,
          nowIso(),
          existing.valid_until ||
            new Date(Date.now() + revenueConfig.quoteValidityDays * 86400000).toISOString(),
          newVersion,
          String(existing.quote_id),
          String(existing.currency || "PAB"),
        );
      getHomesteadDb()
        .prepare("UPDATE revenue_leads SET quote_id = ?, updated_at = ? WHERE lead_id = ?")
        .run(newId, nowIso(), input.requestId);
      quoteId = newId;
    }
  } else {
    const draft = createQuoteDraft(input.requestId);
    if (!draft) return { ok: false as const, error: "quote_create_failed" };
    quoteId = draft.quote_id;
  }

  const validUntil =
    input.validUntil ||
    new Date(Date.now() + revenueConfig.quoteValidityDays * 86400000).toISOString();

  getHomesteadDb()
    .prepare(
      `UPDATE revenue_quotes SET
         items_json = ?, subtotal = ?, discount = ?, tax = ?, tax_rate = ?, tax_label = ?, total = ?,
         scope_text = ?, exclusions_text = ?, terms = ?, notes = ?, valid_until = ?,
         currency = ?, pricing_status = 'PRICED', status = 'DRAFT', immutable = 0
       WHERE quote_id = ? AND status = 'DRAFT'`,
    )
    .run(
      JSON.stringify(totals.items),
      totals.subtotal,
      totals.discount,
      totals.tax,
      totals.taxRate,
      String(input.taxLabel || "").slice(0, 80),
      totals.total,
      String(input.scopeText || "").slice(0, 2000),
      String(input.exclusionsText || "").slice(0, 2000),
      String(input.terms || "").slice(0, 2000),
      String(input.scopeText || "").slice(0, 2000),
      validUntil,
      String(input.currency || "PAB").slice(0, 8),
      quoteId,
    );

  getHomesteadDb()
    .prepare(
      `UPDATE revenue_leads SET commercial_stage = CASE WHEN commercial_stage IN ('','NEW','CONTACTED') THEN 'QUOTED' ELSE commercial_stage END,
         quote_id = ?, updated_at = ? WHERE lead_id = ?`,
    )
    .run(quoteId, nowIso(), input.requestId);

  addRevenueEvent(input.requestId, "QUOTE_DRAFT_SAVED");
  writeCommercialAudit({
    publicId: input.requestId,
    action: "QUOTE_DRAFT_SAVED",
    actor: input.actor,
    reasonPublic: `Borrador cotización ${quoteId} · total ${totals.total}`,
  });

  return { ok: true as const, quote: serializeQuote(quoteRow(quoteId)!), commercial: getCommercialSnapshot(input.requestId) };
}

export function markQuoteSentByAdmin(quoteId: string, actor: string) {
  ensureCommercialSchema();
  const row = quoteRow(quoteId);
  if (!row) return { ok: false as const, error: "not_found" };
  if (String(row.status) !== "DRAFT") return { ok: false as const, error: "not_draft" };
  if (String(row.pricing_status) === "NEEDS_MANUAL_PRICING" || row.total == null) {
    return { ok: false as const, error: "needs_pricing" };
  }
  const at = nowIso();
  getHomesteadDb()
    .prepare(
      `UPDATE revenue_quotes SET status = 'SENT', sent_at = ?, sent_by = ?, immutable = 1 WHERE quote_id = ?`,
    )
    .run(at, actor, quoteId);
  const leadId = String(row.lead_id);
  getHomesteadDb()
    .prepare(
      `UPDATE revenue_leads SET commercial_stage = 'QUOTED', pipeline_stage = 'QUOTE_SENT', updated_at = ? WHERE lead_id = ?`,
    )
    .run(at, leadId);
  scheduleFollowUp(leadId, "QUOTE_SENT", new Date(Date.now() + 48 * 3600 * 1000).toISOString(), "Seguimiento cotización enviada");
  addRevenueEvent(leadId, "QUOTE_SENT");
  writeCommercialAudit({
    publicId: leadId,
    action: "QUOTE_MARKED_SENT",
    actor,
    reasonPublic: `Cotización ${quoteId} marcada enviada por ${actor} (no implica aceptación del cliente)`,
  });
  return { ok: true as const, quote: serializeQuote(quoteRow(quoteId)!), commercial: getCommercialSnapshot(leadId) };
}

export function acceptQuoteByAdmin(quoteId: string, actor: string) {
  ensureCommercialSchema();
  const row = quoteRow(quoteId);
  if (!row) return { ok: false as const, error: "not_found" };
  if (!["SENT", "DRAFT"].includes(String(row.status))) return { ok: false as const, error: "invalid_status" };
  const at = nowIso();
  getHomesteadDb()
    .prepare(
      `UPDATE revenue_quotes SET status = 'ACCEPTED', accepted_at = ?, accepted_by = ?, immutable = 1 WHERE quote_id = ?`,
    )
    .run(at, actor, quoteId);
  const leadId = String(row.lead_id);
  getHomesteadDb()
    .prepare(
      `UPDATE revenue_leads SET commercial_stage = 'ACCEPTED', updated_at = ? WHERE lead_id = ?`,
    )
    .run(at, leadId);
  getHomesteadDb()
    .prepare(`UPDATE revenue_followups SET status = 'STOPPED', completed_at = ? WHERE lead_id = ? AND status = 'PENDING'`)
    .run(at, leadId);
  addRevenueEvent(leadId, "QUOTE_ACCEPTED_BY_ADMIN");
  writeCommercialAudit({
    publicId: leadId,
    action: "QUOTE_ACCEPTED_BY_ADMIN",
    actor,
    reasonPublic: `Aceptación registrada por administrador ${actor}. No es aceptación digital del cliente. No implica cobro.`,
  });
  return { ok: true as const, quote: serializeQuote(quoteRow(quoteId)!), commercial: getCommercialSnapshot(leadId) };
}

export function rejectQuoteByAdmin(quoteId: string, actor: string, reason: string) {
  ensureCommercialSchema();
  const row = quoteRow(quoteId);
  if (!row) return { ok: false as const, error: "not_found" };
  const at = nowIso();
  getHomesteadDb()
    .prepare(
      `UPDATE revenue_quotes SET status = 'REJECTED', rejected_at = ?, rejected_reason = ?, immutable = 1 WHERE quote_id = ?`,
    )
    .run(at, String(reason || "").slice(0, 300), quoteId);
  const leadId = String(row.lead_id);
  addRevenueEvent(leadId, "QUOTE_REJECTED");
  writeCommercialAudit({
    publicId: leadId,
    action: "QUOTE_REJECTED",
    actor,
    reasonPublic: `Cotización rechazada: ${String(reason || "").slice(0, 120)}`,
  });
  return { ok: true as const, quote: serializeQuote(quoteRow(quoteId)!), commercial: getCommercialSnapshot(leadId) };
}

export type CommercialQueue =
  | "new_uncontacted"
  | "followups_today"
  | "followups_overdue"
  | "quotes_pending";

export function listCommercialQueue(queue: CommercialQueue) {
  ensureCommercialSchema();
  const db = getHomesteadDb();
  const start = panamaDayStartIso();
  const end = panamaDayEndIso();

  let sql = `
    SELECT r.public_id as publicId, r.name, r.phone, r.service, r.status, r.created_at as createdAt, r.updated_at as updatedAt,
           COALESCE(NULLIF(l.commercial_stage,''), '') as commercialStage,
           l.next_follow_up_at as nextFollowUpAt,
           l.last_contact_at as lastContactAt,
           l.commercial_owner as owner,
           l.quote_id as quoteId,
           q.status as quoteStatus,
           q.total as quoteTotal,
           l.source, l.utm_json as utmJson
    FROM service_requests r
    LEFT JOIN revenue_leads l ON l.lead_id = r.public_id
    LEFT JOIN revenue_quotes q ON q.quote_id = l.quote_id
    WHERE r.is_test = 0 AND r.status NOT IN ('CANCELLED','COMPLETED')
  `;

  if (queue === "new_uncontacted") {
    sql += ` AND r.status = 'NEW'
      AND (l.lead_id IS NULL OR COALESCE(NULLIF(l.commercial_stage,''),'NEW') = 'NEW')
      AND (l.last_contact_at IS NULL OR l.last_contact_at = '')
      ORDER BY r.created_at DESC LIMIT 80`;
  } else if (queue === "followups_today") {
    sql += ` AND l.next_follow_up_at IS NOT NULL AND l.next_follow_up_at >= ? AND l.next_follow_up_at <= ?
      AND COALESCE(NULLIF(l.commercial_stage,''),'') NOT IN ('ACCEPTED','LOST')
      ORDER BY l.next_follow_up_at ASC LIMIT 80`;
  } else if (queue === "followups_overdue") {
    sql += ` AND l.next_follow_up_at IS NOT NULL AND l.next_follow_up_at < ?
      AND COALESCE(NULLIF(l.commercial_stage,''),'') NOT IN ('ACCEPTED','LOST')
      ORDER BY l.next_follow_up_at ASC LIMIT 80`;
  } else if (queue === "quotes_pending") {
    sql += ` AND q.status = 'SENT'
      AND COALESCE(NULLIF(l.commercial_stage,''),'') NOT IN ('ACCEPTED','LOST')
      ORDER BY q.sent_at DESC LIMIT 80`;
  }

  const rows =
    queue === "followups_today"
      ? (db.prepare(sql).all(start, end) as Array<Record<string, unknown>>)
      : queue === "followups_overdue"
        ? (db.prepare(sql).all(start) as Array<Record<string, unknown>>)
        : (db.prepare(sql).all() as Array<Record<string, unknown>>);

  return rows.map((row) => {
    const origin = resolveOriginLabel(String(row.source || ""), String(row.utmJson || ""));
    let stage = String(row.commercialStage || "").toUpperCase() as CommercialStage;
    if (!COMMERCIAL_STAGES.includes(stage)) {
      stage = inferCommercialStage("", String(row.quoteStatus || ""));
      if (stage === "NEW" && !row.lastContactAt) stage = "NEW";
    }
    return {
      publicId: String(row.publicId),
      name: String(row.name || ""),
      phone: String(row.phone || ""),
      service: String(row.service || ""),
      status: String(row.status || ""),
      createdAt: String(row.createdAt || ""),
      updatedAt: String(row.updatedAt || ""),
      commercialStage: stage,
      commercialStageLabel: commercialStageLabel(stage),
      nextFollowUpAt: row.nextFollowUpAt ? String(row.nextFollowUpAt) : null,
      lastContactAt: row.lastContactAt ? String(row.lastContactAt) : null,
      owner: String(row.owner || ""),
      quoteId: String(row.quoteId || ""),
      quoteStatus: String(row.quoteStatus || ""),
      quoteTotal: row.quoteTotal == null ? null : Number(row.quoteTotal),
      originLabel: origin.originLabel,
    };
  });
}

export function commercialFunnelCounts() {
  ensureCommercialSchema();
  const db = getHomesteadDb();
  const countStage = (stage: string) =>
    (
      db
        .prepare(
          `SELECT COUNT(*) as n FROM revenue_leads l
           JOIN service_requests r ON r.public_id = l.lead_id
           WHERE r.is_test = 0 AND COALESCE(NULLIF(l.commercial_stage,''),'NEW') = ?`,
        )
        .get(stage) as { n: number }
    ).n;
  const quotedValue = (
    db
      .prepare(
        `SELECT COALESCE(SUM(q.total),0) as s FROM revenue_quotes q
         JOIN revenue_leads l ON l.quote_id = q.quote_id
         JOIN service_requests r ON r.public_id = l.lead_id
         WHERE r.is_test = 0 AND q.status IN ('SENT','ACCEPTED') AND q.total IS NOT NULL`,
      )
      .get() as { s: number }
  ).s;
  const acceptedValue = (
    db
      .prepare(
        `SELECT COALESCE(SUM(q.total),0) as s FROM revenue_quotes q
         JOIN revenue_leads l ON l.quote_id = q.quote_id
         JOIN service_requests r ON r.public_id = l.lead_id
         WHERE r.is_test = 0 AND q.status = 'ACCEPTED' AND q.total IS NOT NULL`,
      )
      .get() as { s: number }
  ).s;
  return {
    nuevas: countStage("NEW"),
    contactadas: countStage("CONTACTED"),
    cotizadas: countStage("QUOTED"),
    aceptadas: countStage("ACCEPTED"),
    perdidas: countStage("LOST"),
    valorCotizado: Math.round(quotedValue * 100) / 100,
    valorAceptado: Math.round(acceptedValue * 100) / 100,
    currency: "PAB",
    note: "Valor cotizado ≠ cobrado. No se reporta margen ni rentabilidad aquí.",
  };
}

// silence unused PipelineStage import if tree-shaken oddly
void (null as unknown as PipelineStage);
