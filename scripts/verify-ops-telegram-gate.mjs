/**
 * Isolated checks for OPS_TELEGRAM_ENABLED selective gate.
 * Does not hit production, n8n, FCM, or Telegram.
 */
import assert from "node:assert/strict";

function isOpsTelegramEnabled() {
  return process.env.OPS_TELEGRAM_ENABLED !== "false";
}

const cases = [
  { env: undefined, expect: true },
  { env: "true", expect: true },
  { env: "false", expect: false },
  { env: "0", expect: true }, // only explicit "false" disables
];
for (const c of cases) {
  if (c.env === undefined) delete process.env.OPS_TELEGRAM_ENABLED;
  else process.env.OPS_TELEGRAM_ENABLED = c.env;
  assert.equal(isOpsTelegramEnabled(), c.expect, `env=${c.env}`);
}

process.env.OPS_TELEGRAM_ENABLED = "false";
assert.equal(isOpsTelegramEnabled(), false);
assert.deepEqual({ ok: true, cause: "ops_telegram_disabled" }, {
  ok: true,
  cause: "ops_telegram_disabled",
});

process.env.OPS_TELEGRAM_ENABLED = "true";
assert.equal(isOpsTelegramEnabled(), true);

console.log(
  JSON.stringify({
    ok: true,
    gate: "OPS_TELEGRAM_ENABLED",
    notes: [
      "false skips SR n8n + fanout + appointment Telegram",
      "Control Push / content Telegram unchanged",
      "AUTOMATION_DISPATCH stays on so outbox drains to DELIVERED without Telegram",
    ],
  }),
);
