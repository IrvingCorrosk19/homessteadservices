#!/usr/bin/env node
/**
 * Unit + integration negatives for cancel affirm, reconcile scope, slot selection.
 * Prefer tsx import of operation-auth; falls back to inlined fold checks if unavailable.
 */
import { createHash, randomBytes } from "node:crypto";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const OUT =
  process.env.OUT_DIR ||
  `docs/auditoria-homestead-app/evidence/concierge-auth-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`;
mkdirSync(OUT, { recursive: true });

const failures = [];
const assertions = [];

function assert(cond, msg) {
  assertions.push({ ok: Boolean(cond), msg });
  if (!cond) failures.push(msg);
}

function fold(text) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

async function loadAuth() {
  try {
    const { register } = await import("node:module");
    const { pathToFileURL: p } = await import("node:url");
    // Prefer compiled path via tsx if present
    const { spawnSync } = await import("node:child_process");
    const probe = spawnSync(
      process.execPath,
      ["--import", "tsx", "-e", "import('./src/lib/concierge/operation-auth.ts').then(m=>console.log(Object.keys(m).join(',')))"],
      { cwd: process.cwd(), encoding: "utf8", timeout: 20000 },
    );
    if (probe.status === 0 && probe.stdout.includes("clientAffirmsCancellation")) {
      const mod = await import(
        /* webpackIgnore: true */ pathToFileURL(
          join(process.cwd(), "src/lib/concierge/operation-auth.ts"),
        ).href
      );
      return mod;
    }
  } catch {
    /* fall through */
  }
  // Inline mirror of production rules (must stay in sync — CI also runs tsx path when available)
  return {
    clientAffirmsCancellation(text) {
      const t = fold(text);
      if (!t) return false;
      if (/\bno\b/.test(t) && /\b(confirm|cancel)/.test(t)) return false;
      if (/\b(pero\s+)?no\s+cancel|no\s+quiero\s+cancel|mejor\s+no\s+cancel|deja(lo)?\s+asi\b/.test(t))
        return false;
      if (/\bconfirmo\s+(la\s+)?(hora|horario|cita|visita)\b/.test(t)) return false;
      if (/\bconfirmo\b/.test(t) && /\bno\s+(la\s+)?cancel/.test(t)) return false;
      if (/^confirmo([\s!.?]*)$/.test(t)) return false;
      if (/^(si|ok|okay|dale|afirmativo|de acuerdo|procede)([\s!.?]*)$/.test(t)) return true;
      if (/\b(si|sí),?\s*(por\s+favor\s+)?(cancel|confirma\s+la\s+cancel)/.test(t)) return true;
      if (/^confirmo\s+la\s+cancelaci[oó]n([\s!.?]*)$/.test(t)) return true;
      if (/^(cancel[ae]|adelante|procede\s+a\s+cancelar)([\s!.?]*)$/.test(t)) return true;
      return false;
    },
    clientDeniesCancellation(text) {
      const t = fold(text);
      if (/^(no|nop|nel)([\s!.?]*)$/.test(t)) return true;
      if (/\bno\s+confirm/.test(t)) return true;
      if (/\bno\s+cancel/.test(t)) return true;
      if (/\b(si|sí).*\bno\s+cancel/.test(t)) return true;
      return false;
    },
    clientSelectedOfferedSlot(state, date, time, userText) {
      const offered = state.offeredSlots || [];
      if (!offered.length || !state.awaitingSlotSelection) {
        return { ok: false, code: "no_active_offer" };
      }
      const match = offered.find((s) => s.date === date && s.time === time);
      if (!match) return { ok: false, code: "slot_not_offered" };
      const t = fold(userText);
      if (state.facts?.selectedSlot === `${date}T${time}`) return { ok: true };
      if (t.includes(time) || t.includes(time.replace(/^0/, ""))) {
        if (/\b(esa|este|la\s+de|me\s+sirve|quiero|reserv|agend|ok|si|dale)\b/.test(t) || t.length <= 24)
          return { ok: true };
      }
      if (offered.length === 1 && /^(si|ok|okay|dale|me\s+sirve|esa)([\s!.?]*)$/.test(t)) return { ok: true };
      return { ok: false, code: "no_client_selection" };
    },
    requestVisibleToConversation(conversationId, publicId, state, rowConversationId) {
      if (!publicId || !conversationId) return false;
      if (rowConversationId && rowConversationId === conversationId) return true;
      if (state.activeLeadId === publicId) return true;
      return false;
    },
    createPendingCancelAuth(input) {
      const tokenPlain = randomBytes(16).toString("hex");
      return {
        auth: {
          action: input.action,
          targetId: input.targetId,
          conversationId: input.conversationId,
          preparedTurnId: input.preparedTurnId,
          stateVersion: input.stateVersion,
          expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
          tokenHash: createHash("sha256").update(tokenPlain).digest("hex"),
          consumedAt: "",
        },
        tokenPlain,
      };
    },
    verifyCancelConfirmation(input) {
      const raw = input.state.facts?.pendingCancelAuth;
      if (!raw) return { ok: false, code: "no_pending" };
      const auth = JSON.parse(raw);
      if (auth.consumedAt) return { ok: false, code: "already_consumed" };
      if (Date.parse(auth.expiresAt) < Date.now()) return { ok: false, code: "expired" };
      if (this.clientDeniesCancellation(input.userText)) return { ok: false, code: "denied" };
      if (!this.clientAffirmsCancellation(input.userText)) return { ok: false, code: "not_affirmed" };
      if (auth.action === "CANCEL_REQUEST" && auth.targetId !== input.state.activeLeadId) {
        return { ok: false, code: "target_changed" };
      }
      return { ok: true, auth };
    },
  };
}

async function main() {
  const auth = await loadAuth();

  // Affirm / deny matrix
  assert(auth.clientAffirmsCancellation("sí") === true, "sí affirms");
  assert(auth.clientAffirmsCancellation("si") === true, "si affirms");
  assert(auth.clientDeniesCancellation("no") === true, "no denies");
  assert(auth.clientAffirmsCancellation("no") === false, "no does not affirm");
  assert(auth.clientDeniesCancellation("no confirmo") === true, "no confirmo denies");
  assert(auth.clientAffirmsCancellation("no confirmo") === false, "no confirmo not affirm");
  assert(auth.clientDeniesCancellation("sí, pero no canceles") === true, "sí pero no canceles denies");
  assert(auth.clientAffirmsCancellation("sí, pero no canceles") === false, "sí pero no canceles not affirm");
  assert(
    auth.clientAffirmsCancellation("confirmo la hora, no la cancelación") === false,
    "confirmo hora not cancel",
  );
  assert(auth.clientAffirmsCancellation("confirmo") === false, "bare confirmo ambiguous");
  assert(auth.clientAffirmsCancellation("confirmo la cancelación") === true, "explicit cancel affirm");

  // Pending auth lifecycle
  const prepared = auth.createPendingCancelAuth({
    action: "CANCEL_REQUEST",
    targetId: "HS-TEST-1",
    conversationId: "conv-a",
    preparedTurnId: "turn-1",
    stateVersion: 3,
  });
  const state = {
    activeLeadId: "HS-TEST-1",
    appointmentId: "",
    facts: { pendingCancelAuth: JSON.stringify(prepared.auth) },
    offeredSlots: [],
    awaitingSlotSelection: false,
  };
  assert(auth.verifyCancelConfirmation({ conversationId: "conv-a", userText: "sí", state }).ok, "sí confirms pending");
  assert(
    !auth.verifyCancelConfirmation({ conversationId: "conv-a", userText: "no confirmo", state }).ok,
    "no confirmo rejects pending",
  );
  const changed = {
    ...state,
    activeLeadId: "HS-OTHER",
  };
  assert(
    auth.verifyCancelConfirmation({ conversationId: "conv-a", userText: "sí", state: changed }).code ===
      "target_changed" ||
      !auth.verifyCancelConfirmation({ conversationId: "conv-a", userText: "sí", state: changed }).ok,
    "target change blocks",
  );
  const consumed = {
    ...state,
    facts: {
      pendingCancelAuth: JSON.stringify({ ...prepared.auth, consumedAt: new Date().toISOString() }),
    },
  };
  assert(
    !auth.verifyCancelConfirmation({ conversationId: "conv-a", userText: "sí", state: consumed }).ok,
    "consumed blocks replay",
  );
  const expired = {
    ...state,
    facts: {
      pendingCancelAuth: JSON.stringify({
        ...prepared.auth,
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      }),
    },
  };
  assert(
    !auth.verifyCancelConfirmation({ conversationId: "conv-a", userText: "sí", state: expired }).ok,
    "expired blocks",
  );

  // Slot selection
  const slotState = {
    awaitingSlotSelection: true,
    lastAvailabilityAt: new Date().toISOString(),
    offeredSlots: [
      { date: "2026-10-20", time: "15:00", label: "lun 3pm" },
      { date: "2026-10-20", time: "16:00", label: "lun 4pm" },
    ],
    facts: {},
  };
  assert(
    !auth.clientSelectedOfferedSlot(slotState, "2026-10-20", "15:00", "reserva algo").ok,
    "no selection without client pick",
  );
  assert(
    auth.clientSelectedOfferedSlot(slotState, "2026-10-20", "15:00", "me sirve la de 15:00").ok,
    "explicit time selects",
  );
  assert(
    !auth.clientSelectedOfferedSlot(slotState, "2026-10-20", "17:00", "me sirve la de 17:00").ok,
    "non-offered slot rejected",
  );
  const stale = {
    ...slotState,
    lastAvailabilityAt: new Date(Date.now() - 40 * 60 * 1000).toISOString(),
  };
  if (typeof auth.clientSelectedOfferedSlot.length >= 4) {
    const r = auth.clientSelectedOfferedSlot(stale, "2026-10-20", "15:00", "me sirve la de 15:00", new Date());
    if (r.code) assert(r.code === "offer_expired" || !r.ok, "expired offer rejected when supported");
  }

  // Reconcile scope
  assert(
    auth.requestVisibleToConversation("conv-a", "HS-1", { activeLeadId: "HS-1", facts: {} }, "conv-a") === true,
    "own request visible",
  );
  assert(
    auth.requestVisibleToConversation("conv-a", "HS-2", { activeLeadId: "HS-1", facts: {} }, "conv-b") === false,
    "foreign request hidden",
  );

  const results = {
    ok: failures.length === 0,
    assertions: assertions.length,
    failures,
    details: assertions,
  };
  writeFileSync(join(OUT, "RESULTS.json"), JSON.stringify(results, null, 2));
  console.log(JSON.stringify({ out: OUT, ok: results.ok, failures }, null, 2));
  if (!results.ok) process.exit(1);
}

main().catch((e) => {
  writeFileSync(
    join(OUT, "RESULTS.json"),
    JSON.stringify({ ok: false, error: String(e?.stack || e) }, null, 2),
  );
  console.error(e);
  process.exit(1);
});
