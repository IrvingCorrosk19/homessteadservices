# Conversational mutation map (public concierge)

DATE: 2026-09-01  
SCOPE: customer-facing concierge path only. Admin/contact-form writes are out of this conversational firewall (separate HTTP APIs).

| MUTATION | CALLER | FILE | FUNCTION | REQUIRES ACTION PLAN? | REQUIRES AUTHORIZATION? | IDEMPOTENT? | SAFE? |
| --- | --- | --- | --- | --- | --- | --- | --- |
| INSERT HS | `conciergeTurn` main | `concierge-engine.ts` | `ensureActiveServiceRequest` | Yes (`resolveTurnIntent` + `buildTurnActionPlan`) | `authorizeConversationAction("CREATE_REQUEST")` | Yes (`activeLeadId` reuse) | Yes if gate denies informational |
| INSERT HS | painting SWITCH branch | `concierge-engine.ts` | `ensureActiveServiceRequest` | Yes | `CREATE_REQUEST` auth required; skipped if denied | Yes | Fail closed without auth |
| INSERT HS | late handoff | `concierge-engine.ts` | `createLeadFromConcierge` | Gate before call | `CREATE_REQUEST` | Reuses existing id | Was hidden path; now gated |
| INSERT HS | tool | `concierge-tools.ts` | `create_or_update_lead` | Gate before persist | `CREATE_REQUEST` | Reuses existing | Yes |
| INSERT HS | escalate tool | `concierge-tools.ts` | `escalate_human` | Gate before persist | `CREATE_REQUEST` | No HS unless actionable | Yes |
| INSERT HS | persist helper | `concierge-handoff.ts` | `createLeadFromConcierge` | Gate on new create | `CREATE_REQUEST` | Existing id short-circuit | Yes |
| UPDATE HS | ensure existing | `service-request-lifecycle.ts` | `syncServiceRequestFromState` | Read/enrich | No CREATE | Yes | CHECK_STATUS skips update |
| CANCEL HS | cancel interceptor | `concierge-engine.ts` | `cancelServiceRequest` | Cancel speech-act | `CANCEL_REQUEST` | Idempotent key | Denied if appointment-only |
| CANCEL HS | SWITCH/abandon | `service-transition.ts` | `applyConversationTransition` | Transition kind | `SWITCH_SERVICE` or `CANCEL_REQUEST` | Best-effort | Unauthorized switch does **not** cancel |
| CANCEL HA | interceptor | `concierge-engine.ts` | `cancelAppointmentOnly` | Appointment-only speech-act | Kind check | Yes | HS remains |
| BOOK HA | engine / tool | `concierge-engine.ts` / `concierge-tools.ts` | `create_appointment` | `CREATE_APPOINTMENT` auth + calendar | Slot revalidation | Uniqueness | Denied on last-moment withdrawal / hypothetical |
| RESCHEDULE HA | reprogram | `appointment-reprogram.ts` | `tryReprogramAppointment` | Reprogram intent | Existing HA | Same HS | Original kept if fail |
| Outbox created | persist HS | `service-request-service.ts` | `dispatchServiceRequest` | After INSERT | After gate | Event id | Dry-run skips notify |
| Outbox cancelled | cancel | `service-request-cancellation.ts` | cancel dispatch | After cancel success | After cancel auth | Idempotency key | Telegram fail ≠ delete HS |

**Removed/bypassed dangerous path:** raw text → `canHandoffLead(phone+problem)` → `createLeadFromConcierge` INSERT without speech-act. Now requires `authorizeConversationAction("CREATE_REQUEST")`.

**Fail-closed CREATE:** `ensureActiveServiceRequest` will not INSERT unless the caller passes `authorization.allowed`. Missing authorization is deny (no hidden recompute).

**Contact form / admin APIs** still persist HS outside this firewall (not public chatbot).
