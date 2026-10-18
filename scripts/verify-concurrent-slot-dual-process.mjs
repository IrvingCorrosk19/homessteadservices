/**
 * Dual-process simultaneous createAppointment on the same slot.
 * Existing protection (not new): idx_rev_appt_open_slot UNIQUE partial → capacity 1;
 * createAppointment returns null on SQLITE_CONSTRAINT_UNIQUE; reschedule keeps prior cita.
 *
 * Occupied-after-offer remains in verify-busy-slot-race.json.
 */
import { writeFileSync, mkdirSync, existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import Database from "better-sqlite3";

process.env.DATA_DIR = process.env.DATA_DIR || "data/agent-dev";
process.env.NODE_ENV = process.env.NODE_ENV || "development";
process.env.AI_CONCIERGE_DRY_RUN = "false";
process.env.AI_CONCIERGE_CREATE_LEADS = "true";

const OUT =
  process.env.OUT_DIR || "docs/auditoria-homestead-app/evidence/browser-e2e-widget-remote";
mkdirSync(OUT, { recursive: true });
const dataDir = process.env.DATA_DIR;
const dbPath = join(dataDir, "homestead.sqlite");
const tag = randomBytes(3).toString("hex");
const n0 = parseInt(tag, 16);
// Far-future unique slot so we never need repair UPDATE on prior lab rows.
const date = `2027-${String(1 + (n0 % 9)).padStart(2, "0")}-${String(1 + (n0 % 27)).padStart(2, "0")}`;
const time = `${String(10 + (n0 % 6)).padStart(2, "0")}:${String((n0 % 4) * 15).padStart(2, "0")}`;
const barrierFile = join(dataDir, `.concurrent-barrier-${tag}`);
const workerPath = join(process.cwd(), "scripts", "_concurrent-create-worker.mjs");

const { startConcierge } = await import("../src/lib/concierge-engine.ts");
const { touchConversation, getConversation } = await import("../src/lib/concierge-store.ts");
const { toolUpsertRequest } = await import("../src/lib/concierge/business-tools.ts");
const { createAppointment, rescheduleAppointment, getAppointment } = await import(
  "../src/lib/revenue-store.ts"
);

function seed(convId, phone, problem) {
  const conv = getConversation(convId);
  touchConversation(convId, {
    state: {
      ...conv.state,
      primaryService: "plumbing",
      service: "plumbing",
      problem,
      name: `Dual ${phone.slice(-4)}`,
      phone,
      phoneE164: `+507${phone}`,
      contactStatus: "VALID",
      location: "Costa del Este",
      propertyType: "house",
      bookingIntent: true,
    },
  });
}

const db0 = new Database(dbPath, { readonly: true });
const indexes = db0
  .prepare(
    `SELECT name, sql FROM sqlite_master WHERE tbl_name = 'revenue_appointments' AND type = 'index'`,
  )
  .all();
db0.close();
const uniqueOpenSlot = indexes.find((i) => /idx_rev_appt_open_slot/i.test(String(i.name || "")));
const capacityConfigured = 1;

const n = n0 % 8000;
const phoneA = `6699${String(1000 + n).padStart(4, "0")}`.slice(0, 8);
const phoneB = `6688${String(1000 + n).padStart(4, "0")}`.slice(0, 8);

const cA = startConcierge("127.0.0.1", { test: `dual-a-${tag}` });
seed(cA, phoneA, `dual A ${tag}`);
const leadA = String((await toolUpsertRequest(cA, `dual A ${tag}`)).data?.publicId || "");
seed(cA, phoneA, `dual A ${tag}`);

const cB = startConcierge("127.0.0.1", { test: `dual-b-${tag}` });
seed(cB, phoneB, `dual B ${tag}`);
const leadB = String((await toolUpsertRequest(cB, `dual B ${tag}`)).data?.publicId || "");
seed(cB, phoneB, `dual B ${tag}`);

function runWorker(leadId, label) {
  return new Promise((resolve) => {
    // Quote paths: repo folder contains a space ("HOMESTEAD SERVICES").
    const child = spawn(
      `npx tsx "${workerPath}" "${leadId}" "${date}" "${time}" "${barrierFile}" "${label}"`,
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          DATA_DIR: dataDir,
          NODE_ENV: "development",
          AI_CONCIERGE_DRY_RUN: "false",
        },
        stdio: ["ignore", "pipe", "pipe"],
        shell: true,
      },
    );
    let out = "";
    let errOut = "";
    child.stdout.on("data", (d) => {
      out += d.toString();
    });
    child.stderr.on("data", (d) => {
      errOut += d.toString();
    });
    child.on("close", (code) => {
      let parsed = null;
      for (const line of out.trim().split("\n").filter(Boolean)) {
        try {
          const j = JSON.parse(line);
          if (j && j.label === label) parsed = j;
        } catch {
          /* skip log noise */
        }
      }
      resolve(
        parsed || {
          label,
          id: null,
          err: errOut.slice(0, 400) || out.slice(0, 400),
          exitCode: code,
        },
      );
    });
  });
}

const pA = runWorker(leadA, "A");
const pB = runWorker(leadB, "B");
await new Promise((r) => setTimeout(r, 500));
writeFileSync(barrierFile, "go", "utf8");
const [rA, rB] = await Promise.all([pA, pB]);
try {
  if (existsSync(barrierFile)) unlinkSync(barrierFile);
} catch {
  /* ignore */
}

const db = new Database(dbPath);
const openAtSlot = db
  .prepare(
    `SELECT appointment_id, lead_id, status FROM revenue_appointments
     WHERE date = ? AND start_time = ? AND status IN ('REQUESTED','PROPOSED','CONFIRMED','RESCHEDULED')`,
  )
  .all(date, time);
db.close();

const winners = [rA, rB].filter((r) => r?.id);
const losers = [rA, rB].filter((r) => !r?.id);
const bookOk =
  Boolean(uniqueOpenSlot) &&
  winners.length === 1 &&
  losers.length === 1 &&
  openAtSlot.length === 1 &&
  openAtSlot[0].appointment_id === winners[0].id;

const homeDate = `2027-${String(1 + ((n0 + 3) % 9)).padStart(2, "0")}-${String(1 + ((n0 + 5) % 27)).padStart(2, "0")}`;
const homeTime = "09:00";
const phoneR = `6677${String(2000 + n).padStart(4, "0")}`.slice(0, 8);
const cR = startConcierge("127.0.0.1", { test: `dual-r-${tag}` });
seed(cR, phoneR, `dual resched ${tag}`);
const leadR = String((await toolUpsertRequest(cR, `dual resched ${tag}`)).data?.publicId || "");
const homeId = createAppointment(leadR, homeDate, homeTime, "CONFIRMED", {
  source: "CHAT",
  notes: `dual home ${tag}`,
});
const before = getAppointment(homeId);
const moved = rescheduleAppointment(homeId, date, time, { actor: "concierge" });
const after = getAppointment(homeId);
const reschedOk =
  Boolean(homeId) &&
  moved.ok === false &&
  String(moved.reason) === "slot_taken" &&
  after?.date === before?.date &&
  after?.startTime === before?.startTime;

const payload = {
  ok: bookOk && reschedOk,
  capacityConfigured,
  uniqueIndex: uniqueOpenSlot ? { name: uniqueOpenSlot.name, sql: uniqueOpenSlot.sql } : null,
  slot: { date, time },
  attempts: { A: rA, B: rB },
  openAtSlot,
  bookOk,
  reschedule: {
    homeId,
    before: before ? { date: before.date, time: before.startTime } : null,
    moved,
    after: after ? { date: after.date, time: after.startTime } : null,
    reschedOk,
  },
  note: "verify-busy-slot-race.json = occupied-after-offer. This file = dual-process simultaneous write.",
};
writeFileSync(join(OUT, "verify-concurrent-slot-dual-process.json"), JSON.stringify(payload, null, 2));
console.log(JSON.stringify({ ok: payload.ok, bookOk, reschedOk, winners: winners.length, open: openAtSlot.length }, null, 2));
process.exit(payload.ok ? 0 : 1);
