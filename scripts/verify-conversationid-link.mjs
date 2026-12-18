/**
 * Directed: upsert lead links service_requests.conversation_id to the chat id.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import Database from "better-sqlite3";

process.env.DATA_DIR = process.env.DATA_DIR || "data/agent-dev";
process.env.NODE_ENV = "development";
process.env.AI_CONCIERGE_DRY_RUN = "false";
process.env.AI_CONCIERGE_CREATE_LEADS = "true";

const OUT =
  process.env.OUT_DIR || "docs/auditoria-homestead-app/evidence/deploy-candidate-eef0bfb";
mkdirSync(OUT, { recursive: true });

const { startConcierge } = await import("../src/lib/concierge-engine.ts");
const { getConversation, touchConversation } = await import("../src/lib/concierge-store.ts");
const { toolUpsertRequest } = await import("../src/lib/concierge/business-tools.ts");

const tag = randomBytes(3).toString("hex");
const phone = `6552${String(Date.now()).slice(-4)}`;
const id = startConcierge("127.0.0.1", { test: `cid-link-${tag}` });
const c = getConversation(id);
touchConversation(id, {
  state: {
    ...c.state,
    primaryService: "plumbing",
    service: "plumbing",
    problem: "fuga fregadero",
    name: "Vera Link",
    phone,
    phoneE164: `+507${phone}`,
    contactStatus: "VALID",
    location: "Costa del Este",
    propertyType: "apartment",
    facts: { ...(c.state.facts || {}), unit: "2B" },
  },
});
const upsert = await toolUpsertRequest(id, "fuga fregadero");
const db = new Database(join(process.env.DATA_DIR, "homestead.sqlite"), { readonly: true });
const leadId = getConversation(id)?.state.activeLeadId || "";
const row = leadId
  ? db
      .prepare(
        `SELECT public_id, conversation_id FROM service_requests WHERE public_id = ?`,
      )
      .get(leadId)
  : null;
db.close();

const checks = {
  upsertOk: Boolean(upsert.ok),
  leadId: Boolean(leadId),
  conversationIdColumnMatches: String(row?.conversation_id || "") === id,
};
const ok = Object.values(checks).every(Boolean);
const payload = {
  ok,
  shaNote: "eef0bfb",
  conversationId: id,
  leadId,
  row,
  checks,
  upsertCode: upsert.code,
  note: "lifecycle conversationId on ServiceRequestInput → service_requests.conversation_id",
};
writeFileSync(join(OUT, "verify-conversationid-link.json"), JSON.stringify(payload, null, 2));
console.log(JSON.stringify(payload, null, 2));
process.exit(ok ? 0 : 1);
