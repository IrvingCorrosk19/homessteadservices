/**
 * Isolated rollback semantics for agent_version pins (no prod, no image swap).
 * Proves: lowering desired version does not rewrite existing v4 pins.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";

process.env.DATA_DIR = process.env.DATA_DIR || "data/agent-dev";
process.env.NODE_ENV = "development";

const OUT =
  process.env.OUT_DIR || "docs/auditoria-homestead-app/evidence/deploy-candidate-eef0bfb";
mkdirSync(OUT, { recursive: true });

const { startConcierge } = await import("../src/lib/concierge-engine.ts");
const {
  resolveAndPinConversationEngine,
  pinConversationAgentVersion,
  getConversationAgentVersion,
  getConversationEngine,
} = await import("../src/lib/concierge/turn-store.ts");

const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
}

const id = startConcierge("127.0.0.1", { test: `rollback-v4-${randomBytes(2).toString("hex")}` });
resolveAndPinConversationEngine(id, "n8n");
pinConversationAgentVersion(id, "v4");
check("pinned_v4", getConversationAgentVersion(id) === "v4" && getConversationEngine(id) === "n8n", {
  engine: getConversationEngine(id),
  agent: getConversationAgentVersion(id),
});

// Simulate ops lowering desired to v2: pin must remain v4
const flip = pinConversationAgentVersion(id, "v2");
check("desired_v2_does_not_rewrite_pin", !flip.ok && getConversationAgentVersion(id) === "v4", flip);

const payload = {
  ok: checks.every((c) => c.ok),
  conversationId: id,
  implications: [
    "Stopping new traffic to v4 (flag/webhook) does not migrate existing v4 chats.",
    "Rolling back to an image without agent_turn leaves v4-pinned chats without a compatible handler.",
    "SQLite rows (requests/appointments) must be preserved; do not restore pre-deploy DB over newer data.",
  ],
  checks,
};
writeFileSync(join(OUT, "verify-rollback-agent-version.json"), JSON.stringify(payload, null, 2));
console.log(JSON.stringify({ ok: payload.ok }, null, 2));
process.exit(payload.ok ? 0 : 1);
