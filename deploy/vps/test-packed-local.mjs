/**
 * Run applyPackedExtraction against a simulated state on the VPS host via tsx if available,
 * otherwise print analysis only.
 */
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

const root = "/opt/apps/homestead";
process.chdir(root);
process.env.DATA_DIR = "/opt/apps/homestead/data";

const { applyPackedExtraction } = await import(
  pathToFileURL(join(root, "src/lib/concierge/packed-extraction.ts")).href
).catch(async () => {
  // Try compiled path — not available; use dynamic tsx
  const { register } = await import("node:module");
  throw new Error("direct import failed");
});

const prior = {
  contactStatus: "UNKNOWN",
  primaryService: "plumbing",
  service: "plumbing",
  problem: "fuga de plomeria debajo del lavamanos",
  detectedServices: ["plumbing"],
  facts: {},
  factConfidence: {},
};

const text = "Soy Luz Probe telefono 65557703 estoy en Paitilla";
const next = applyPackedExtraction(prior, text);
console.log({
  contact: next.contactStatus,
  phone: next.phone,
  loc: next.location,
  name: next.name,
  svc: next.primaryService || next.service,
  problem: next.problem,
});
