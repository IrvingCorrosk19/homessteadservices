# HOMESTEAD CONVERSATIONAL INTELLIGENCE — FINAL ARCHITECTURE AUDIT

DATE: 2026-09-01 America/Panama  
GIT HEAD (committed): `dbb7f1faaca31396684df1bc04dc43e7b23347a3` (`main`)  
WORKING TREE: uncommitted conversational-intelligence work may sit on top of HEAD  
METHOD: read runtime code (not prior certification prose)  
PRODUCTION: not inspected destructively; this audit is local/code-level  

This document describes **what the code actually does**, then maps human failures A–D to that path.

---

## 1. Entry: API → session

| Step | File | Function | Notes |
| --- | --- | --- | --- |
| HTTP POST | `src/app/api/concierge/chat/route.ts` | `POST` | Origin check, IP rate limit, cookie `hs_cid` |
| Session create | same | `startConcierge` via engine | New conversation cookie |
| Hydrate | same | `GET` | Last 30 messages; offered-slot TTL via `areOfferedSlotsActive` |
| Turn | `src/lib/concierge-engine.ts` | `conciergeTurn` | Authoritative turn |

Concurrency: `tryBeginTurn` (`concierge-store.ts`) sets `processing=1` so a second concurrent turn on the same conversation returns `busy`. `endTurn` clears it. `bumpStateVersion` increments `facts.stateVersion` for photo/async guards.

---

## 2. Actual `conciergeTurn` order (current code)

Observed sequence in `conciergeTurn`:

```
getConversation
tryBeginTurn
addMessage(user)
reconcileTransactionState          // conversation-state write; not HS INSERT
detectFullConversationReset        // early return; cancelExistingHs=false
INJECTION_RE                       // early return; no HS
detectCustomerCancellationIntent   // may CANCEL HS/HA then return
detectConversationTransition       // SWITCH may cancel HS (applyConversationTransition)
classifyActionableServiceIntent    // logged; does not INSERT
extractCasualFacts                 // packed extraction + mergeParsedWhen
retrieveCustomerMemory             // read-only DB
tryReprogramAppointment            // may mutate HA then return
digital-lock forced switch
playbook / photo / vision branches
interpretTurnRoute
slot selection
determineNextAction + runCognitiveTurn   // perception + planner BEFORE INSERT
ensureActiveServiceRequest               // INSERT HS only if speech-act CREATE
slot-selected early return
decideCalendarExecution / checkAvailability
ops / request-history / memory / booking-nudge
  (if API key: inject as GROUNDED_*; else early return)
runCognitiveTurn (again if key; calendar-aware)
completeTurn (OpenAI)
fallbackReply
determineNextAction
enforceDeterministicAsk
validateNaturalResponse / repair
persist assistant message
```

**OpenAI is still not the CREATE authority.** Deterministic `classifyActionableServiceIntent` + `classifyExistingRequestOperation` gate INSERT. Planner/perception now run **before** INSERT. `completeTurn` still runs **after** INSERT when a key is present.

---

## 3. Where OpenAI is called

| Call | File | Function | Model | Temp | Timeout | Retry |
| --- | --- | --- | --- | --- | --- | --- |
| Chat completions | `concierge-engine.ts` | `completeTurn` | `OPENAI_CONCIERGE_MODEL` \|\| `OPENAI_TEXT_MODEL` \|\| **`gpt-4o`** | **0.5** | 28s abort | 2 attempts, 600ms |
| Vision (digital lock) | separate vision path | photo turns | not this audit’s public text turn | | | |

`completeTurn` sends `tools: CONCIERGE_TOOLS`, last **10** history messages, compact ESTADO JSON, RESPONSE_PLAN, optional CALENDAR_RESULT / GROUNDED_COMPANY_OR_MEMORY_TRUTH. Max **3** tool rounds.

**What OpenAI is asked to determine:** natural Spanish, whether to call tools (`create_appointment`, `check_availability`, `cancel_service_request`, `get_customer_context`, …). It is **not** asked for a structured `shouldCreateRequest` before INSERT. By the time it runs, HS may already exist.

**If `OPENAI_API_KEY` is empty:** no `completeTurn`; `fallbackReply` + deterministic engines. Tests use empty key.

---

## 4. Deterministic BEFORE OpenAI (semantic + mutation)

| Concern | File | Function |
| --- | --- | --- |
| New vs same transaction | `concierge-transaction.ts` | `detectNewTransactionSignal`, `reconcileTransactionState` |
| Catalog vs need vs problem | `concierge/actionable-intent.ts` | `classifyActionableServiceIntent` |
| Existing HS speech-act | `concierge/existing-request-operation.ts` | `classifyExistingRequestOperation` |
| Cancel kinds | `concierge/cancellation-intent.ts` | `detectCustomerCancellationIntent` |
| Cancel execute | `service-request-cancellation.ts` | `cancelServiceRequest` |
| Service switch/add | `concierge/service-transition.ts` | `detectConversationTransition`, `applyConversationTransition` |
| Packed facts | `concierge/packed-extraction.ts` | `applyPackedExtraction` |
| Dates (America/Panama) | `concierge-datetime.ts` | `parseNaturalDateTime`, `parseClock` |
| Valid CREATE gate | `concierge/service-request-lifecycle.ts` | `hasValidServiceIntent`, `ensureActiveServiceRequest` |
| Next ask | `concierge/conversation-next-action.ts` | `determineNextAction` |

---

## 5. Deterministic AFTER OpenAI

| Concern | File | Function |
| --- | --- | --- |
| CONFIRM_OR_BOOK without LLM | `concierge-engine.ts` | `executeConciergeTool("create_appointment")` |
| Ask rewrite | `conversation-next-action.ts` | `enforceDeterministicAsk` |
| Style | `natural-style.ts` | `applyNaturalStyleGuard` |
| Commitments | `natural-response-validator.ts` | `validateNaturalResponse`, `repairNaturalResponse` |
| Booking/availability claims | `concierge-integrity.ts` | `enforceBookingIntegrity`, `enforceAvailabilityIntegrity` |

---

## 6. Premature mutation (the shared root class)

Human failures A, B, C share:

**business write before a complete speech-act / action plan.**

| Failure | Mechanism in code (historical) | Status in current working tree |
| --- | --- | --- |
| **A** HS-114 catalog | `problem.length>=8` / trade word → `ensureActiveServiceRequest` | **Gated:** `informationalOnly` / no CREATE on catalog (`actionable-intent.ts`) |
| **B** HS-116 cancel+preserve | `ac` matched `activa`; `detectNewTransactionSignal` cleared 115; SWITCH; CREATE 116 | **Gated:** `classifyExistingRequestOperation` before switch/create; lexical word boundary |
| **C** HS-117 vague sink | declarative trade statement = CREATE | **Gated:** CREATE only `ACTIONABLE`\|`EXPLICIT`; PROBLEM_MENTION = POSSIBLE |
| **D** packed re-ask | `fallbackReply` asked day/time if phone+zone known, ignoring `preferredDate/Time` | **Gated:** extract all facts; fallback honors clock; `hasRequestedExactWhen` → calendar |

**Remaining architectural gap:**

`completeTurn` (OpenAI) still runs **after** INSERT when a key is present. Planner/perception (`runCognitiveTurn`) now run before INSERT, but they are deterministic — not a structured OpenAI intent verdict. OpenAI failure cannot create HS (classifier would have to allow it first). Isolated tests (`OPENAI_API_KEY=""`) never exercise live naturalness.

`applyConversationTransition(SWITCH_SERVICE)` can still **cancel** an HS before packed extraction finishes on that same turn (abandon+new service). Cancel interceptor is supposed to run first for cancel verbs.

`reconcileTransactionState` still runs at turn start (conversation-state write). It is blocked from treating cancel/reschedule as a new job; bare `ahora`/`mejor` are no longer NEW_NEED.

---

## 7. `hasValidServiceIntent`

`src/lib/concierge/service-request-lifecycle.ts`

- If `userText` present: `classifyActionableServiceIntent(text)`. Informational → false. `createServiceRequest` → true. Ack + existing `activeLeadId` → true.
- If no text: existing `activeLeadId` → true; else classify `state.problem`.

Used by: `ensureActiveServiceRequest`, `create_or_update_lead` tool.

---

## 8. `detectNewTransactionSignal`

`src/lib/concierge-transaction.ts`

Returns false on cancel/reschedule ops, time-reschedule with HA/HS. Other-trade without `createServiceRequest` does not start a new transaction. `NEW_NEED` is now verb-scoped (`ahora quiero|necesito|…`), not bare `ahora`.

On true: `reconcileTransactionState` clears `activeLeadId`, `appointmentId`, digital-lock checklist.

---

## 9. `ensureActiveServiceRequest`

`service-request-lifecycle.ts` → `createEarlyRequest` → `persistServiceRequest` + `dispatchServiceRequest` (email/n8n; Telegram via that dispatch). Outbox: `service_request.created`.

Called from:

1. `conciergeTurn` main path (before calendar / OpenAI)
2. SWITCH to painting early branch
3. ADD another service path (after clearing `activeLeadId` when actionable)

Idempotent reuse of `activeLeadId`. Informational / cancel / CHECK_STATUS: no INSERT.

---

## 10. Active service selection

`detectServices` / `choosePrimary` / `resolvePrimaryFromMessage` (`playbook-engine.ts`, `service-intent.ts`). Packed extraction sets `primaryService` unless `informationalOnly`. Existing-request remainder uses `speechTextForNewWork` so cancel clause trades are not new jobs.

---

## 11. HS reference resolution

`existing-request-operation.ts` `resolveReferencedRequest`: full folio, short numeric (`la 114`), service selector, ordinals, `la otra`, listed IDs from prior assistant messages. Authorized pool only (customer/tenant scoped via cancel target resolver). Ambiguity → clarification, no guess.

---

## 12. Pending question vs extraction

`lastAskedField` in packed extraction **only** enables **bare** name/unit/quantity/short location replies (≤4 tokens, no `detectServices` hit). Full messages always run name, phone, location zones, building, `mergeParsedWhen`. `pendingQuestion` is not an exclusive filter.

---

## 13. Fact / schedule persistence

Conversation SQLite state (`concierge-store`). Phone via `classifyPhone`. When: `preferredDate` ISO Panama, `preferredTime` `HH:MM`, facts `originalWhenExpression`, `resolvedLocalDate`. Corrections: last explicit parse wins; slot-confirmed dates locked unless reschedule signal.

---

## 14. Cancellation routing

1. `detectCustomerCancellationIntent`
2. `resolveCancellationTarget` (ownership)
3. `cancelServiceRequest` (soft cancel, audit, outbox `service_request.cancelled`, optional HA release)
4. Appointment-only: `cancelAppointmentOnly`
5. Reset: `applyFullConversationReset` with `cancelExistingHs: false`

No physical `DELETE FROM service_requests` in cancel module.

---

## 15. Multi-intent

- Mixed catalog + need: `MIXED_QUESTION_AND_REQUEST` → one HS if actionable clause exists
- Cancel + `créame otra`: split; remainder authorized as EXPLICIT new job
- Preserve (`la otra déjala activa`): constraint, not SWITCH
- Interruption: `interpretTurnRoute` + objective `interruptedGoal`; with API key, model sees INTERRUPCIÓN block instead of stealing the turn

---

## 16. Tools

`src/lib/concierge-tools.ts` `CONCIERGE_TOOLS` / `executeConciergeTool`:

`record_service_intelligence`, `remember_customer_facts`, `search_services`, `create_or_update_lead` (gated), `check_availability`, `create_appointment`, `reschedule_appointment`, `cancel_appointment`, `cancel_service_request`, `get_customer_context` (phone isolation), `escalate_human`.

No arbitrary SQL. Calendar from `checkAvailability`. Observations: `formatToolObservation` → model as `role=tool`.

Public “cuántas solicitudes tengo” is **not** a dedicated interceptor; CHECK_STATUS **blocks CREATE** but a grounded list reply is only reliable if OpenAI calls `get_customer_context` or memory has a valid phone.

---

## 17. Response validation

`validateNaturalResponse`: known-fact re-asks (`detectRepeatedQuestion`, including slot), unsupported commitments, stale service, internal terms. Repair strips internals / fake booking claims / slot re-ask.

---

## 18. Stale async

`processing` flag; `stateVersion`; digital-lock `VisionJobIdentity` (conversationId, photoId, serviceContextId, stateVersion, requestId). Incompatible photo replies blocked.

---

## 19. Three truths (as implemented)

| Kind | Where |
| --- | --- |
| Conversational | `ConversationState`, packed facts, `originalWhenExpression` |
| Business | `service_requests`, `revenue_appointments`, cancellation columns |
| World/tool | `checkAvailability`, persist results, outbox delivery |

LLM must not invent calendar/HS success (prompt + validators). It still does not **decide** CREATE; the backend classifier does.

---

## 20. OpenAI vs formatter (section 40)

**Finding:** With a key, OpenAI composes speech and may call tools, but **primary CREATE/CANCEL/SWITCH decisions are deterministic and often already executed.** That is safer for business authority and weaker for “semantic intelligence first.” Isolated tests (`OPENAI_API_KEY=""`) never exercise live naturalness.

---

## 21. Regex inventory (not a chatbot replacement)

**Appropriate (syntax):** phone, `HS-YYYY-NNNNNN`, Panama clock/date, injection deny list, cookie parse.

**Speech-act (necessary but incomplete):** `actionable-intent.ts`, `cancellation-intent.ts`, `existing-request-operation.ts`, `calendar-action.ts` affirmations. These are **policies + operators**, not a phrase table for the four human sentences. They will miss some natural language; OpenAI is supposed to cover residue **after** safety gates.

**Must not grow:** test sentences (`seme danio`, Irving packed line, HS-114/116/117) in production modules.

---

## 22. Memory / historical vs active

`retrieveCustomerMemory` / `getCustomerContextByPhone`: historical `priorRequests` marked `historicalOnly: true` in tool result. `applyRetrievedMemory` fills identity/location gaps; does not set `activeLeadId` from history.

---

## 23. UI cards

`buildRequestCard` in `service-request-lifecycle.ts`; `buildSessionSnapshot` exposes `requestCard`, chips, slot groups. Widget: `ConciergeWidget.tsx`.

---

## 24. Forensic IDs (do not delete)

From prior human/prod evidence (backup / conversation dumps; live DB may have been wiped):

| Folio | Why created (code class) |
| --- | --- |
| HS-2026-000114 | Catalog/typo treated as `problem` + valid intent |
| HS-2026-000115 | Legitimate plumbing request in same conversation |
| HS-2026-000116 | Cancel utterance reinterpreted as AC job after `activa`/`ac` and reconcile |
| HS-2026-000117 | Vague sink mention → declarative plumbing CREATE |

This audit does **not** run production DELETE or cleanup.

---

## 25. Target pipeline vs actual

| Target | Actual |
| --- | --- |
| Perceive → plan → validate → mutate | Deterministic perceive/plan then INSERT if CREATE; OpenAI still after INSERT |
| OpenAI interprets | OpenAI phrases + tools; CREATE/CANCEL remain backend speech-act |
| Tools then speak | Calendar often queried in engine before model; model may query again |
| Request history | `answerAuthorizedRequestHistory` + CHECK_STATUS blocks CREATE |

**Implemented correction (without replacing engines):** `determineNextAction` + `runCognitiveTurn` **before** `ensureActiveServiceRequest`; CREATE gated by `createServiceRequest`; OpenAI off the INSERT path; grounded CHECK_STATUS from authorized customer memory.

---

## 26. Hard-gate implication for CERTIFIED

Live **30 Browser Tab + gpt-4o** naturalness ≥ 9 is **not** established by this audit. Isolated `conciergeTurn` with empty API key cannot certify Naturalness. Status after this phase must remain **NOT CERTIFIED** until those gates pass—regardless of A–D isolated PASS.
