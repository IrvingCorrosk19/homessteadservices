/**
 * Directed race: target slot occupied after offer / before book|reschedule.
 * - Book race: no new appointment; alternatives refreshed.
 * - Reschedule race: prior cita kept; alternatives offered.
 * - Lab inject BUSY_SLOT_AFTER_OFFER (optional path).
 *
 * Usage: node --import tsx scripts/verify-busy-slot-race.mjs
 * Env: DATA_DIR (default data/agent-dev). Does not mass-cancel production/lab rows.
 */
import { writeFileSync, mkdirSync, unlinkSync, existsSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import Database from "better-sqlite3";

process.env.DATA_DIR = process.env.DATA_DIR || "data/agent-dev";
process.env.NODE_ENV = process.env.NODE_ENV || "development";
process.env.AI_CONCIERGE_DRY_RUN = "false";
process.env.AI_CONCIERGE_CREATE_LEADS = "true";
delete process.env.CONCIERGE_TEST_INJECT;

const OUT =
  process.env.OUT_DIR ||
  "docs/auditoria-homestead-app/evidence/browser-e2e-widget-remote";
mkdirSync(OUT, { recursive: true });

const dataDir = process.env.DATA_DIR;
const dbPath = join(dataDir, "homestead.sqlite");
const injectFile = join(dataDir, ".concierge-test-inject");

const { startConcierge } = await import("../src/lib/concierge-engine.ts");
const { getConversation, touchConversation } = await import("../src/lib/concierge-store.ts");
const {
  toolUpsertRequest,
  toolBookAppointment,
  toolCheckAvailability,
  toolReschedule,
} = await import("../src/lib/concierge/business-tools.ts");
const { createAppointment, getAppointment } = await import("../src/lib/revenue-store.ts");

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${detail}`);
}

function spokenLabel(time) {
  const [hStr, mStr] = String(time).split(":");
  let h = Number(hStr);
  const m = mStr || "00";
  const am = h < 12;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${am ? "a. m." : "p. m."}`;
}

function seedState(conversationId, phone8, problem) {
  const conv = getConversation(conversationId);
  const phone = String(phone8).replace(/\D/g, "").slice(-8);
  touchConversation(conversationId, {
    state: {
      ...conv.state,
      primaryService: "plumbing",
      service: "plumbing",
      problem,
      name: `Carlos Race ${phone.slice(-4)}`,
      customerName: `Carlos Race ${phone.slice(-4)}`,
      phone,
      phoneE164: `+507${phone}`,
      contactStatus: "VALID",
      locationText: "Punta Pacífica apto 12B",
      location: "Punta Pacífica",
      propertyType: "apartment",
      facts: { ...(conv.state.facts || {}), unit: "12B", apartment: "12B", location: "Punta Pacífica" },
      bookingIntent: true,
    },
  });
  return phone;
}

function apptRow(appointmentId) {
  const db = new Database(dbPath);
  const row = db
    .prepare(
      `SELECT appointment_id, lead_id, date, start_time, status
       FROM revenue_appointments WHERE appointment_id = ?`,
    )
    .get(appointmentId);
  db.close();
  return row;
}

function clearInject() {
  delete process.env.CONCIERGE_TEST_INJECT;
  if (existsSync(injectFile)) unlinkSync(injectFile);
}

function setInject(flag) {
  writeFileSync(injectFile, flag, "utf8");
  process.env.CONCIERGE_TEST_INJECT = flag;
}

try {
  clearInject();
  const tag = randomBytes(2).toString("hex");

  // --- A) Book race: occupy offered slot before book ---
  const nTag = parseInt(tag, 16) % 9000;
  const phoneA = String(66880000 + nTag);
  const phoneB = String(66881000 + nTag);
  const phoneR = String(66882000 + nTag);
  const phoneX = String(66883000 + nTag);
  const phoneI = String(66884000 + nTag);

  const custA = startConcierge("127.0.0.1", { test: `busy-book-${tag}` });
  seedState(custA, phoneA, `fuga race book ${tag}`);
  const upA = await toolUpsertRequest(custA, `fuga race book ${tag}`);
  const leadA = String(upA.data?.publicId || "");
  record("A_upsert", upA.ok && leadA, `lead=${leadA}`);
  // Re-apply contact after upsert (tool may narrow state).
  seedState(custA, phoneA, `fuga race book ${tag}`);

  const availA = await toolCheckAvailability(custA);
  const slotsA = availA.data?.slots || [];
  record("A_avail", slotsA.length >= 2, `n=${slotsA.length}`);
  const target = slotsA[0];
  const alt = slotsA[1];

  // Blocker conversation books the same target first.
  const blocker = startConcierge("127.0.0.1", { test: `busy-blocker-${tag}` });
  seedState(blocker, phoneB, `bloqueador race ${tag}`);
  const upB = await toolUpsertRequest(blocker, `bloqueador race ${tag}`);
  const leadB = String(upB.data?.publicId || "");
  // Occupy via store (avoids Telegram notify side-effect); race is still a real DB conflict.
  const blockerAppt = createAppointment(leadB, target.date, target.time, "CONFIRMED", {
    source: "CHAT",
    notes: `busy-slot-race blocker ${tag}`,
  });
  record(
    "A_blocker_booked",
    Boolean(blockerAppt),
    `appt=${blockerAppt || ""} slot=${target.date} ${target.time}`,
  );

  // Customer A still sees the (now stale) offer — concurrent race.
  seedState(custA, phoneA, `fuga race book ${tag}`);
  {
    const c = getConversation(custA);
    touchConversation(custA, {
      state: {
        ...c.state,
        awaitingSlotSelection: true,
        lastAvailabilityAt: new Date().toISOString(),
        offeredSlots: slotsA.slice(0, 3),
        activeLeadId: leadA,
        appointmentId: "",
        contactStatus: "VALID",
      },
    });
  }
  const bookRace = await toolBookAppointment(custA, {
    date: target.date,
    time: target.time,
    userText: `Me sirve ${spokenLabel(target.time)}`,
  });
  const aAppts = (() => {
    const db = new Database(dbPath);
    const rows = db
      .prepare(
        `SELECT appointment_id, date, start_time, status FROM revenue_appointments
         WHERE lead_id = ? AND status IN ('CONFIRMED','RESCHEDULED','PROPOSED','REQUESTED')`,
      )
      .all(leadA);
    db.close();
    return rows;
  })();
  const bookMsg = String(bookRace.message || "");
  record(
    "A_book_slot_taken",
    bookRace.ok === false && bookRace.code === "slot_taken" && aAppts.length === 0,
    `ok=${bookRace.ok} code=${bookRace.code} appts=${aAppts.length} msg=${bookMsg.slice(0, 120)}`,
  );
  record(
    "A_book_offers_alternatives",
    /opciones|horario|cuál/i.test(bookMsg) || (Array.isArray(bookRace.data?.slots) && bookRace.data.slots.length > 0),
    `slots=${(bookRace.data?.slots || []).length} hasAltHint=${/opciones|cuál/i.test(bookMsg)}`,
  );

  // --- B) Reschedule race: keep prior cita ---
  const custR = startConcierge("127.0.0.1", { test: `busy-resched-${tag}` });
  seedState(custR, phoneR, `fuga race resched ${tag}`);
  const upR = await toolUpsertRequest(custR, `fuga race resched ${tag}`);
  const leadR = String(upR.data?.publicId || "");
  seedState(custR, phoneR, `fuga race resched ${tag}`);
  const availR = await toolCheckAvailability(custR);
  const slotsR = (availR.data?.slots || []).filter(
    (s) => !(s.date === target.date && s.time === target.time),
  );
  record("B_avail", slotsR.length >= 2, `n=${slotsR.length}`);
  const home = slotsR[0];
  const moveTo = slotsR[1];
  const homeApptId = String(
    createAppointment(leadR, home.date, home.time, "CONFIRMED", {
      source: "CHAT",
      notes: `busy-slot-race home ${tag}`,
    }) || "",
  );
  {
    const c = getConversation(custR);
    touchConversation(custR, {
      state: {
        ...c.state,
        appointmentId: homeApptId,
        preferredDate: home.date,
        preferredTime: home.time,
        activeLeadId: leadR,
        contactStatus: "VALID",
      },
    });
  }
  const before = apptRow(homeApptId);
  record(
    "B_home_booked",
    Boolean(homeApptId) && before?.date === home.date && before?.start_time === home.time,
    `appt=${homeApptId} ${before?.date} ${before?.start_time}`,
  );

  // Occupy moveTo with a third lead (createAppointment after upsert).
  const custX = startConcierge("127.0.0.1", { test: `busy-occupy-${tag}` });
  seedState(custX, phoneX, `ocupa destino ${tag}`);
  const upX = await toolUpsertRequest(custX, `ocupa destino ${tag}`);
  const leadX = String(upX.data?.publicId || "");
  const occupyId = createAppointment(leadX, moveTo.date, moveTo.time, "CONFIRMED", {
    source: "CHAT",
    notes: `busy-slot-race occupy ${tag}`,
  });
  record("B_occupy_target", Boolean(occupyId), `occupy=${occupyId} slot=${moveTo.date} ${moveTo.time}`);

  seedState(custR, phoneR, `fuga race resched ${tag}`);
  {
    const c = getConversation(custR);
    touchConversation(custR, {
      state: {
        ...c.state,
        appointmentId: homeApptId,
        preferredDate: home.date,
        preferredTime: home.time,
        awaitingSlotSelection: true,
        lastAvailabilityAt: new Date().toISOString(),
        offeredSlots: [home, moveTo, alt || moveTo].filter(Boolean),
        contactStatus: "VALID",
        facts: { ...(c.state.facts || {}), pendingConfirmation: "RESCHEDULE", unit: "12B" },
      },
    });
  }
  const resched = await toolReschedule(custR, {
    date: moveTo.date,
    time: moveTo.time,
    userText: `Quiero reprogramar; me sirve ${spokenLabel(moveTo.time)}`,
  });
  const after = apptRow(homeApptId);
  const reschedMsg = String(resched.message || "");
  record(
    "B_reschedule_rejected",
    resched.ok === false && resched.code === "slot_taken",
    `ok=${resched.ok} code=${resched.code} msg=${reschedMsg.slice(0, 140)}`,
  );
  record(
    "B_prior_cita_conservada",
    after?.date === before?.date &&
      after?.start_time === before?.start_time &&
      ["CONFIRMED", "RESCHEDULED"].includes(after?.status),
    `before=${before?.date} ${before?.start_time} after=${after?.date} ${after?.start_time} status=${after?.status}`,
  );
  record(
    "B_alternatives_offered",
    /conservamos|opciones|cuál/i.test(reschedMsg) ||
      (Array.isArray(resched.data?.slots) && resched.data.slots.length > 0) ||
      Boolean(resched.data?.retainedAppointmentId),
    `retained=${resched.data?.retainedAppointmentId || ""} slots=${(resched.data?.slots || []).length}`,
  );
  const live = getAppointment(homeApptId);
  record(
    "B_state_still_points_home",
    getConversation(custR)?.state.appointmentId === homeApptId &&
      live?.date === home.date &&
      live?.startTime === home.time,
    `stateAppt=${getConversation(custR)?.state.appointmentId} live=${live?.date} ${live?.startTime}`,
  );

  // --- C) Injection path (lab) ---
  const custI = startConcierge("127.0.0.1", { test: `busy-inject-${tag}` });
  seedState(custI, phoneI, `fuga inject ${tag}`);
  const upI = await toolUpsertRequest(custI, `fuga inject ${tag}`);
  const leadI = String(upI.data?.publicId || "");
  seedState(custI, phoneI, `fuga inject ${tag}`);
  const availI = await toolCheckAvailability(custI);
  const slotsI = availI.data?.slots || [];
  const free = slotsI.find((s) => !(s.date === target.date && s.time === target.time) && !(s.date === moveTo.date && s.time === moveTo.time)) || slotsI[0];
  setInject("BUSY_SLOT_AFTER_OFFER");
  {
    const c = getConversation(custI);
    touchConversation(custI, {
      state: {
        ...c.state,
        awaitingSlotSelection: true,
        lastAvailabilityAt: new Date().toISOString(),
        offeredSlots: slotsI.slice(0, 3),
        activeLeadId: leadI,
        contactStatus: "VALID",
      },
    });
  }
  const injectBook = await toolBookAppointment(custI, {
    date: free.date,
    time: free.time,
    userText: `Me sirve ${spokenLabel(free.time)}`,
  });
  clearInject();
  const iAppts = (() => {
    const db = new Database(dbPath);
    const rows = db
      .prepare(
        `SELECT appointment_id FROM revenue_appointments
         WHERE lead_id = ? AND status IN ('CONFIRMED','RESCHEDULED','PROPOSED','REQUESTED')`,
      )
      .all(leadI);
    db.close();
    return rows;
  })();
  record(
    "C_inject_busy_blocks_book",
    injectBook.ok === false && injectBook.code === "slot_taken" && iAppts.length === 0,
    `ok=${injectBook.ok} code=${injectBook.code} appts=${iAppts.length}`,
  );
} catch (err) {
  clearInject();
  record("SCRIPT_ERROR", false, String(err?.stack || err));
}

const ok = results.every((r) => r.ok);
const payload = {
  ok,
  at: new Date().toISOString(),
  dataDir,
  results,
};
writeFileSync(join(OUT, "verify-busy-slot-race.json"), JSON.stringify(payload, null, 2));
console.log(JSON.stringify({ out: join(OUT, "verify-busy-slot-race.json"), ok, failed: results.filter((r) => !r.ok).map((r) => r.name) }, null, 2));
process.exit(ok ? 0 : 1);
