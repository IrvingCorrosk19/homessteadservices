/**
 * Same-turn slot → book path (no early "reviso y confirmo" return when ready).
 * Run: npx tsx scripts/slot-same-turn-book-behavior.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseClock } from "../src/lib/concierge-datetime.ts";
import { getAppointmentReadiness, readinessCustomerAsk } from "../src/lib/concierge/appointment-readiness.ts";
import type { ConversationState } from "../src/lib/concierge-store.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const engine = readFileSync(join(root, "src/lib/concierge-engine.ts"), "utf8");

let failed = 0;
function ok(name: string, value: unknown) {
  if (!value) {
    failed += 1;
    console.error("FAIL", name);
  } else console.log("PASS", name);
}

ok("no SLOT_SELECTED_EARLY_RETURN", !/SLOT_SELECTED_EARLY_RETURN/.test(engine));
ok("SLOT_SELECTED_CONTINUE_BOOK present", /SLOT_SELECTED_CONTINUE_BOOK/.test(engine));
ok("SLOT_SELECTED_NEEDS_DATA present", /SLOT_SELECTED_NEEDS_DATA/.test(engine));
ok("readinessCustomerAsk used", /readinessCustomerAsk/.test(engine));
ok("parseClock y media", parseClock("12 y media mañana") === "12:30");
ok("parseClock 4pm", parseClock("4:00 p. m.") === "16:00");

const readyState = {
  name: "Cliente Prueba",
  phone: "+50760001234",
  contactStatus: "VALID",
  location: "San Miguelito",
  propertyType: "house",
  primaryService: "plumbing",
  service: "plumbing",
  problem: "gotera en el techo",
  pendingSlot: { date: "2026-10-10", time: "16:00", label: "4:00 p. m." },
  preferredDate: "2026-10-10",
  preferredTime: "16:00",
  facts: {},
} as ConversationState;

const ready = getAppointmentReadiness(readyState, readyState.pendingSlot);
ok("ready when slot+identity complete", ready.ready === true);

const incomplete = getAppointmentReadiness(
  { ...readyState, location: "", propertyType: "ph", buildingName: "", unit: "" } as ConversationState,
  readyState.pendingSlot,
);
ok("incomplete missing building/unit", incomplete.ready === false);
ok("customer ask is human", !/APPOINTMENT_READINESS/.test(readinessCustomerAsk(incomplete)));

if (failed) {
  console.error(`\nFAILED: ${failed}`);
  process.exit(1);
}
console.log("\nALL PASS");
