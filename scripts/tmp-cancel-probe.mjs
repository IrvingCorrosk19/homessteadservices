process.env.DATA_DIR = "C:/Proyectos/HOMESTEAD SERVICES/data/e2e-cert";
const { cancelServiceRequest } = await import("../src/lib/service-request-cancellation.ts");
const { getRequestByPublicId } = await import("../src/lib/service-requests.ts");
const { authorizeConversationAction } = await import("../src/lib/concierge/conversation-action-gate.ts");
const { isAffirmativeResponse } = await import("../src/lib/concierge/calendar-action.ts");
const { resolveShortReplyIntent } = await import("../src/lib/concierge/affirmative-context.ts");

const text = "sí, cancélala";
console.log("aff", isAffirmativeResponse(text));
console.log("short", resolveShortReplyIntent(text, {
  facts: { pendingAction: "CONFIRM_CANCEL_REQUEST", pendingCancelRequestIds: "HS-2026-000287" },
  activeLeadId: "HS-2026-000287",
}));
const id = "HS-2026-000287";
const before = getRequestByPublicId(id);
console.log("before", before && { status: before.status, phone: before.phone });
const auth = authorizeConversationAction("CANCEL_REQUEST", {
  text: "quiero cancelar mi solicitud",
  state: {
    activeLeadId: id,
    phone: before?.phone || "",
    contactStatus: "VALID",
    service: "plumbing",
    primaryService: "plumbing",
    facts: {},
  },
  conversationId: "test",
  targetId: id,
});
console.log("auth", auth);
const r = cancelServiceRequest({
  requestId: id,
  actor: "CUSTOMER_AI",
  source: "CUSTOMER_AI",
  reason: "test",
  reasonCategory: "CUSTOMER_CHANGED_MIND",
  conversationId: "test",
  idempotencyKey: `service_request.cancelled:${id}:manual2`,
  notify: false,
});
console.log("cancel", r);
console.log("after", getRequestByPublicId(id)?.status);
