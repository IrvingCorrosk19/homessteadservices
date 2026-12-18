/**
 * Directed: foreign folio cannot be reconciled/consulted from another conversation.
 * Layer: functions + DB (tsx), not browser.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";

process.env.DATA_DIR = process.env.DATA_DIR || "data/agent-dev";
process.env.NODE_ENV = "development";
process.env.AI_CONCIERGE_DRY_RUN = "false";
process.env.AI_CONCIERGE_CREATE_LEADS = "true";

const OUT =
  process.env.OUT_DIR || "docs/auditoria-homestead-app/evidence/deploy-candidate-eef0bfb";
mkdirSync(OUT, { recursive: true });

const { startConcierge } = await import("../src/lib/concierge-engine.ts");
const { getConversation, touchConversation } = await import("../src/lib/concierge-store.ts");
const { toolUpsertRequest, toolReconcileRequest } = await import("../src/lib/concierge/business-tools.ts");

const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
}

const tag = randomBytes(2).toString("hex");
const ownerId = startConcierge("127.0.0.1", { test: `folio-owner-${tag}` });
const phone = `6561${String(1000 + (parseInt(tag, 16) % 8000)).padStart(4, "0")}`.slice(0, 8);
touchConversation(ownerId, {
  state: {
    ...getConversation(ownerId).state,
    primaryService: "plumbing",
    service: "plumbing",
    problem: `fuga folio ${tag}`,
    name: "Owner Folio",
    phone,
    phoneE164: `+507${phone}`,
    contactStatus: "VALID",
    location: "San Francisco",
    propertyType: "house",
  },
});
const upsert = await toolUpsertRequest(ownerId, `fuga folio ${tag}`);
const leadId = getConversation(ownerId)?.state.activeLeadId || "";
check("owner_upsert", Boolean(upsert.ok && leadId), { leadId, code: upsert.code });

const ownerRec = toolReconcileRequest(ownerId, leadId);
check(
  "owner_can_reconcile_own",
  ownerRec.ok === true && String(ownerRec.data?.publicId || leadId) === leadId,
  { ok: ownerRec.ok, code: ownerRec.code, data: ownerRec.data },
);

const strangerId = startConcierge("127.0.0.1", { test: `folio-stranger-${tag}` });
const strangerRec = toolReconcileRequest(strangerId, leadId);
check(
  "stranger_opaque_deny",
  strangerRec.ok === false && strangerRec.code === "not_authorized",
  { ok: strangerRec.ok, code: strangerRec.code, message: strangerRec.message },
);
check(
  "stranger_no_leak",
  !String(strangerRec.message || "").includes(leadId) &&
    !/CANCELLED|OPEN|scheduled/i.test(String(JSON.stringify(strangerRec.data || {}))),
  String(strangerRec.message || "").slice(0, 120),
);

const payload = {
  ok: checks.every((c) => c.ok),
  shaNote: "eef0bfb",
  ownerId,
  strangerId,
  leadId,
  note: "lifecycle conversation_id gates reconcile; foreign folio → opaque not_authorized",
  checks,
};
writeFileSync(join(OUT, "verify-foreign-folio-auth.json"), JSON.stringify(payload, null, 2));
console.log(JSON.stringify({ ok: payload.ok, failed: checks.filter((c) => !c.ok).map((c) => c.name) }, null, 2));
process.exit(payload.ok ? 0 : 1);
