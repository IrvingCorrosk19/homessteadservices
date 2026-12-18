/**
 * Directed: engine/agent_version pin semantics for rollout + rollback docs.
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
const { getConversation, touchConversation, addMessage } = await import("../src/lib/concierge-store.ts");
const {
  resolveAndPinConversationEngine,
  getConversationEngine,
  pinConversationAgentVersion,
  getConversationAgentVersion,
} = await import("../src/lib/concierge/turn-store.ts");

const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
}

// Fresh chat desired n8n → pins n8n
const fresh = startConcierge("127.0.0.1", { test: `pin-fresh-${randomBytes(2).toString("hex")}` });
const e1 = resolveAndPinConversationEngine(fresh, "n8n");
check("fresh_pins_n8n", e1 === "n8n" && getConversationEngine(fresh) === "n8n", e1);
const a1 = pinConversationAgentVersion(fresh, "v4");
check("fresh_pins_v4", a1.ok && getConversationAgentVersion(fresh) === "v4", a1);

// Cannot flip agent version once pinned
const flip = pinConversationAgentVersion(fresh, "v2");
check("v4_cannot_flip_to_v2", !flip.ok && flip.reason === "agent_version_pinned", flip);

// Prior-work unpinned stays legacy when desired=n8n
const prior = startConcierge("127.0.0.1", { test: `pin-prior-${randomBytes(2).toString("hex")}` });
addMessage(prior, "user", "tengo una fuga");
addMessage(prior, "assistant", "ok");
const e2 = resolveAndPinConversationEngine(prior, "n8n");
check("prior_work_stays_legacy", e2 === "legacy" && getConversationEngine(prior) === "legacy", e2);

// Engine pin sticky
const sticky = resolveAndPinConversationEngine(fresh, "legacy");
check("engine_pin_sticky_n8n", sticky === "n8n", sticky);

const ok = checks.every((c) => c.ok);
const payload = {
  ok,
  note: "Rollback to prior image does not rewrite agent_version/engine pins; v4-started chats remain pinned v4 and need v4 webhook+agent_turn or recoverable errors.",
  checks,
};
writeFileSync(join(OUT, "verify-agent-version-pin.json"), JSON.stringify(payload, null, 2));
console.log(JSON.stringify({ ok, failed: checks.filter((c) => !c.ok).map((c) => c.name) }, null, 2));
process.exit(ok ? 0 : 1);
