/**
 * Real browser (Playwright) widget cancel scopes A/B + reload.
 * Not fetch-only: drives ConciergeWidget UI, screenshots, DB correlation.
 */
import { chromium } from "playwright";
import { writeFileSync, mkdirSync, existsSync, renameSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";

const base = process.env.CONCIERGE_BASE_URL || "http://127.0.0.1:3095";
const OUT =
  process.env.OUT_DIR || "docs/auditoria-homestead-app/evidence/browser-e2e-widget-remote";
const dataDir = process.env.DATA_DIR || "data/agent-dev";
const capDir = join(OUT, "CAPTURAS");
const corrDir = join(OUT, "CORRELACION");
mkdirSync(capDir, { recursive: true });
mkdirSync(corrDir, { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const runPrefix = `cancel-browser-${stamp}`;
const results = [];
const transcript = [];

function record(name, ok, detail) {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${detail}`);
}

async function dismissOverlays(page) {
  await page.evaluate(() => {
    document.querySelectorAll("nextjs-portal").forEach((n) => n.remove());
    document
      .querySelectorAll('[data-nextjs-toast], [data-nextjs-dialog-overlay]')
      .forEach((n) => n.remove());
  }).catch(() => {});
}

async function openChat(page, { fresh = false } = {}) {
  await dismissOverlays(page);
  const dialog = page.getByRole("dialog", { name: /Asistente/i });
  if (!(await dialog.isVisible().catch(() => false))) {
    const openers = [
      page.getByRole("button", { name: /Abrir chat/i }),
      page.getByRole("button", { name: /Cuéntame qué necesitas/i }),
    ];
    for (const btn of openers) {
      if (await btn.isVisible().catch(() => false)) {
        await btn.click();
        break;
      }
    }
  }
  await dialog.waitFor({ state: "visible", timeout: 15000 });
  if (fresh) {
    const nueva = page.getByRole("button", { name: /Nueva solicitud/i });
    if (await nueva.isVisible().catch(() => false)) {
      await nueva.click();
      await page.waitForTimeout(2500);
    }
  }
  await dismissOverlays(page);
}

async function isBusy(page) {
  const busyRe = /Procesando tu mensaje|Revisando tu mensaje|ENVIANDO/i;
  const busyText = await page.getByText(busyRe).first().isVisible().catch(() => false);
  const sending = await page.getByRole("button", { name: /ENVIANDO/i }).isVisible().catch(() => false);
  return busyText || sending;
}

async function waitReady(page) {
  const input = page.getByRole("textbox", { name: /Escribe tu mensaje/i });
  await input.waitFor({ state: "visible", timeout: 20000 });
  for (let i = 0; i < 120; i++) {
    if (!(await isBusy(page))) {
      const send = page.getByRole("button", { name: /^Enviar$/i });
      const canType = await input.isEditable().catch(() => true);
      if (canType && (await send.isVisible().catch(() => false))) return input;
    }
    await page.waitForTimeout(500);
  }
  return input;
}

async function sayOnce(page, text) {
  const input = await waitReady(page);
  await dismissOverlays(page);
  const beforeLen = ((await page.locator('[role="dialog"]').innerText().catch(() => "")) || "").length;
  await input.fill(text);
  const responsePromise = page
    .waitForResponse(
      (res) =>
        res.url().includes("/api/concierge/chat") && res.request().method() === "POST",
      { timeout: 180000 },
    )
    .catch(() => null);
  await page.getByRole("button", { name: /^Enviar$/i }).click();
  const res = await responsePromise;
  let apiReply = "";
  let apiCard = null;
  let status = res?.status() || 0;
  if (res) {
    const json = await res.json().catch(() => ({}));
    apiReply = String(json.reply || json.error || json.code || "");
    apiCard = json.requestCard || null;
  }
  for (let i = 0; i < 60; i++) {
    const busy = await isBusy(page);
    const nowLen = ((await page.locator('[role="dialog"]').innerText().catch(() => "")) || "").length;
    if (!busy && nowLen > beforeLen + Math.min(text.length, 8)) break;
    await page.waitForTimeout(400);
  }
  await waitReady(page);
  const ui = (await page.locator('[role="dialog"]').innerText().catch(() => "")) || "";
  return { apiReply, apiCard, status, ui };
}

function isTransientFail(apiReply, status, ui) {
  const t = `${apiReply} ${ui}`.toLowerCase();
  return (
    status === 429 ||
    /\brate\b/.test(apiReply) ||
    /no se pudo enviar|demasiad|int[eé]ntalo|reintentar|rate.?limit/i.test(t)
  );
}

async function say(page, text, shotName) {
  let last = { apiReply: "", apiCard: null, status: 0, ui: "" };
  for (let attempt = 1; attempt <= 4; attempt++) {
    last = await sayOnce(page, text);
    if (!isTransientFail(last.apiReply, last.status, last.ui)) break;
    console.log(`RETRY ${attempt} after transient: status=${last.status} reply=${last.apiReply.slice(0, 80)}`);
    await page.waitForTimeout(4000 * attempt);
  }
  transcript.push({
    user: text,
    at: new Date().toISOString(),
    apiReply: last.apiReply.slice(0, 400),
    requestCard: last.apiCard,
    uiSnippet: last.ui.slice(-1200),
    status: last.status,
  });
  if (shotName) {
    const path = join(capDir, `${runPrefix}-${shotName}.png`);
    await page.locator('[role="dialog"]').screenshot({ path }).catch(async () => {
      await page.screenshot({ path, fullPage: false });
    });
    console.log("SHOT", path);
  }
  return last.apiReply || last.ui;
}

function dbSnapshot(conversationId, knownLeadId = "") {
  const db = new Database(join(dataDir, "homestead.sqlite"), { readonly: true });
  try {
    const conv = db
      .prepare(`SELECT id, lead_public_id, state_json FROM concierge_conversations WHERE id = ?`)
      .get(conversationId);
    let state = {};
    try {
      state = JSON.parse(conv?.state_json || "{}");
    } catch {
      state = {};
    }
    const leadId =
      state.activeLeadId ||
      state.facts?.lastCancelledRequestId ||
      knownLeadId ||
      conv?.lead_public_id ||
      "";
    const sr = leadId
      ? db
          .prepare(
            `SELECT public_id, status, service, cancelled_at, cancellation_source
             FROM service_requests WHERE public_id = ?`,
          )
          .get(leadId)
      : null;
    const appts = leadId
      ? db
          .prepare(
            `SELECT appointment_id, status, date, start_time, assigned_to
             FROM revenue_appointments WHERE lead_id = ? ORDER BY created_at`,
          )
          .all(leadId)
      : [];
    return { conversationId, leadId, state, sr, appts };
  } finally {
    db.close();
  }
}

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  locale: "es-PA",
});
const page = await context.newPage();
let conversationId = "";
let ok = true;

try {
  await page.goto(base + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(1500);
  await dismissOverlays(page);
  await openChat(page, { fresh: true });

  const phone = `6544${String(Date.now()).slice(-4)}`;
  await say(page, "Hola, tengo una fuga en el lavamanos de la cocina", "01-saludo");
  await say(
    page,
    `Soy Clara Browser, teléfono ${phone}, vivo en San Francisco apto 4`,
    "02-contacto-hs",
  );
  let slotsUi = await say(page, "¿Qué horarios tienen disponibles?", "03-slots");
  if (!/\d{1,2}:\d{2}|a\.\s*m\.|p\.\s*m\./i.test(slotsUi)) {
    slotsUi = await say(page, "Muéstrame horarios disponibles esta semana", "03b-slots");
  }
  // Parse first offered clock from assistant reply (12h a.m./p.m.)
  const offer = slotsUi.match(/(\d{1,2}):(\d{2})\s*([ap])\.\s*m\./i);
  let pick = "Me sirve la opción 1";
  if (offer) {
    const h = offer[1];
    const m = offer[2];
    const ap = offer[3].toLowerCase() === "p" ? "p. m." : "a. m.";
    pick = `Me sirve ${h}:${m} ${ap}`;
  }
  console.log("PICK", pick, "from slots:", String(slotsUi).slice(0, 160));
  let bookedReply = await say(page, pick, "04-reserva");
  if (!/confirmad|qued[oó]|visita|reserv|programad/i.test(bookedReply)) {
    bookedReply = await say(page, "Me sirve la primera opción de la lista", "04b-reserva-retry");
  }

  // Resolve conversation id from cookie
  const cookies = await context.cookies(base);
  const cidCookie = cookies.find((c) => c.name === "hs_cid");
  conversationId = cidCookie?.value || "";
  record("cookie_cid", Boolean(conversationId), conversationId || "missing");

  let snap = dbSnapshot(conversationId);
  const knownLead = snap.leadId;
  const apptId = snap.state.appointmentId || snap.appts.find((a) => !/CANCELLED/i.test(a.status))?.appointment_id || "";
  record(
    "booked",
    Boolean(apptId && snap.leadId),
    `lead=${snap.leadId} appt=${apptId} sr=${snap.sr?.status || "?"} reply=${String(bookedReply).slice(0, 80)}`,
  );
  if (!apptId) {
    throw new Error("booking_failed_no_appointment");
  }

  // A) cancel appointment only — expect one confirmation ask then execute on sí
  const prepA = await say(page, "Quiero cancelar solo la cita, no la solicitud", "05-prep-cancel-cita");
  const confA =   await say(page, "sí", "06-confirm-cancel-cita");
  snap = dbSnapshot(conversationId, knownLead);
  const apptRow = apptId
    ? snap.appts.find((a) => a.appointment_id === apptId)
    : snap.appts[0];
  const apptCancelled = /CANCELLED/i.test(String(apptRow?.status || ""));
  const cardAfterA = transcript[transcript.length - 1]?.requestCard;
  const noLiveVisit =
    !cardAfterA?.when ||
    cardAfterA?.status === "open" ||
    (/solicitud (sigue )?activ|registrada/i.test(confA) && !/visita confirmada/i.test(confA));
  record("cancel_appt_db", apptCancelled, `status=${apptRow?.status || "?"}`);
  record(
    "sr_open_after_appt_cancel",
    Boolean(snap.sr) && !/cancel/i.test(String(snap.sr.status || "")),
    `sr.status=${snap.sr?.status || "?"} card.when=${cardAfterA?.when || ""} card.status=${cardAfterA?.status || ""}`,
  );
  record("no_live_visit_card", noLiveVisit && apptCancelled, {
    when: cardAfterA?.when || "",
    status: cardAfterA?.status || "",
    preferredWhen: cardAfterA?.preferredWhen || "",
  });

  const confirmAsksA = transcript.filter((t) =>
    /confirmas que (deseas )?cancel|responde\s+"sí"/i.test(t.apiReply || ""),
  ).length;
  // After one "sí", must not ask again for appointment cancel
  const reAskA = /confirmas que (deseas )?cancel/i.test(confA);
  record(
    "single_confirm_appt",
    apptCancelled && !reAskA && confirmAsksA <= 2,
    `reAsk=${reAskA} confirmAsks=${confirmAsksA} prep=${String(prepA).slice(0, 60)}`,
  );

  // Reload — same cookie/conversation; do NOT click Nueva solicitud
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1500);
  await dismissOverlays(page);
  await openChat(page, { fresh: false });
  await page.waitForTimeout(2500);
  await page.locator('[role="dialog"]').screenshot({
    path: join(capDir, `${runPrefix}-07-reload-estado.png`),
  });
  const reloadUi = (await page.locator('[role="dialog"]').allInnerTexts()).join("\n");
  const snapReload = dbSnapshot(conversationId, knownLead);
  const sameLead = snapReload.leadId === snap.leadId;
  const stillCancelled = /CANCELLED/i.test(
    String(snapReload.appts.find((a) => a.appointment_id === apptId)?.status || ""),
  );
  const srNotCancelled = !/cancel/i.test(String(snapReload.sr?.status || ""));
  const uiKeepsLead = !snap.leadId || reloadUi.includes(snap.leadId) || /abierta|abierto|solicitud/i.test(reloadUi);
  record("reload_same_lead", sameLead, `lead=${snapReload.leadId}`);
  record("reload_appt_cancelled_sr_open", stillCancelled && srNotCancelled, {
    appt: snapReload.appts.find((a) => a.appointment_id === apptId)?.status,
    sr: snapReload.sr?.status,
  });
  record("reload_ui_keeps_open_request", uiKeepsLead, "dialog after reload");

  // B) cancel full request — one sí after prepare
  const prepB = await say(page, "Quiero cancelar la solicitud completa", "08-prep-cancel-solicitud");
  const confB = await say(page, "sí", "09-confirm-cancel-solicitud");
  const reAskB = /confirmas que (deseas )?cancel/i.test(confB);
  let snapB = dbSnapshot(conversationId, knownLead);
  let srCancelled =
    /cancel/i.test(String(snapB.sr?.status || "")) || Boolean(snapB.sr?.cancelled_at);
  // Diagnostic second sí only if first did not execute (counts as FAIL for single-confirm)
  if (!srCancelled && reAskB) {
    await say(page, "sí", "09b-second-confirm-solicitud");
    snapB = dbSnapshot(conversationId, knownLead);
    srCancelled =
      /cancel/i.test(String(snapB.sr?.status || "")) || Boolean(snapB.sr?.cancelled_at);
  }
  record("cancel_request_db", srCancelled, `sr.status=${snapB.sr?.status || "?"} cancelled_at=${snapB.sr?.cancelled_at || ""}`);
  record(
    "single_confirm_request",
    srCancelled && !reAskB,
    `reAsk=${reAskB} prep=${String(prepB).slice(0, 80)} conf=${String(confB).slice(0, 80)}`,
  );

  writeFileSync(
    join(corrDir, `${runPrefix}-db.json`),
    JSON.stringify({ afterBook: snap, afterApptCancel: snap, afterReload: snapReload, afterRequestCancel: snapB }, null, 2),
  );
} catch (err) {
  ok = false;
  record("runtime", false, String(err?.stack || err));
  await page.screenshot({ path: join(capDir, `${runPrefix}-ERROR.png`), fullPage: true }).catch(() => {});
} finally {
  await browser.close();
}

ok = ok && results.every((r) => r.ok);
const report = {
  ok,
  layer: "navegador",
  tool: "playwright-chromium",
  conversationId,
  runPrefix,
  results,
  transcript,
  at: new Date().toISOString(),
};
const outPath = join(OUT, "verify-browser-widget-cancel-scopes.json");
writeFileSync(outPath, JSON.stringify(report, null, 2));
console.log(ok ? "ALL PASS" : "SOME FAIL", outPath);
process.exit(ok ? 0 : 1);
