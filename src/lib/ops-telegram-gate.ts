/**
 * Selective gate for Homestead ops Telegram (solicitudes + agenda).
 * Content / Meta / approvals use other paths and keep TELEGRAM_BOT_TOKEN.
 *
 * OPS_TELEGRAM_ENABLED=false → skip delivery only; outbox/audit/push stay active.
 */
export function isOpsTelegramEnabled() {
  return process.env.OPS_TELEGRAM_ENABLED !== "false";
}
