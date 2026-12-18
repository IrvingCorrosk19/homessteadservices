/** Child worker for verify-concurrent-slot-dual-process.mjs */
import { existsSync } from "node:fs";

const leadId = process.argv[2];
const date = process.argv[3];
const time = process.argv[4];
const barrier = process.argv[5];
const label = process.argv[6] || "?";

const deadline = Date.now() + 20000;
while (!existsSync(barrier) && Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, 5));
}

const { createAppointment } = await import("../src/lib/revenue-store.ts");
let id = null;
let err = "";
try {
  id = createAppointment(leadId, date, time, "CONFIRMED", {
    source: "CHAT",
    notes: `dual-process ${label}`,
  });
} catch (e) {
  err = String(e?.message || e);
}
console.log(JSON.stringify({ label, leadId, id, err }));
