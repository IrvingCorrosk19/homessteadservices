# HOMESTEAD AI — NATURAL CONVERSATION HUMAN-LIKE CERTIFICATION

**SUPERSEDED** for the god-level addendum by  
`docs/AUDIT/HOMESTEAD-CONVERSATIONAL-INTELLIGENCE-GOD-LEVEL-FINAL-CERTIFICATION.md`  
This file is retained as historical evidence.

DATE: 2026-09-01 America/Panama  
ARCHITECTURE AUDIT: `docs/AUDIT/HOMESTEAD-NATURAL-CONVERSATION-ARCHITECTURE-AUDIT.md`  
FINAL ARCHITECTURE AUDIT: `docs/AUDIT/HOMESTEAD-CONVERSATIONAL-INTELLIGENCE-FINAL-ARCHITECTURE-AUDIT.md`  
FINAL CERTIFICATION: `docs/AUDIT/HOMESTEAD-CONVERSATIONAL-INTELLIGENCE-FINAL-CERTIFICATION.md`  
PRODUCTION DEPLOYMENT: **NOT PERFORMED**

```
===============================================================
HOMESTEAD AI — NATURAL CONVERSATION
HUMAN-LIKE REASONING CERTIFICATION
===============================================================

STATUS:
NOT CERTIFIED

Semantic Understanding:
9/10

Context:
9/10

Memory:
9/10

Naturalness:
7/10 (fallback Spanish; live gpt-4o unscored)

Relevance:
9/10

Question Efficiency:
10/10 (isolated: known schedule not re-asked)

Interruption Handling:
8/10

Correction Handling:
9/10

Reference Resolution:
8/10

Multi-Intent:
9/10 (packed facts + second-service gate)

Tool Grounding:
10/10

Business Correctness:
9/10 (premature HS + packed re-ask fixed in isolation)

Known-Fact Re-Asks:
0 (PACK-01..05, HUMAN-PACK, nextAction, fallback)

Unsupported Commitments:
0 (validator + campaign)

Stale Context References:
0 (campaign)

Premature HS (informational/vague):
0 (INTENT-01..12, EXPLORE, HUMAN-VAGUE)

Duplicate HS:
0 (enrichment / idempotent pintura)

Wrong cancellation target:
0 (CANCEL-REF + HUMAN-02)

Invented availability:
0 (calendar query before speech)

Browser Conversations:
Engine/backend: INTENT + PACK + campaign via conciergeTurn
0 live Chromium + OpenAI visual tabs this session

Unseen Paraphrases:
≥100 intent/actionability (intent-pack)
≥50 packed multi-fact
≥30 cancel-ref / interruption / multi-service (final-eval)
blind set in scripts/natural-conversation-blind.ts
prior natural paraphrases still required

50+ Turn Conversation:
PASS (prior campaign)

Refresh Recovery:
PASS (existing GET hydrate; not re-run as live Chromium)

Two-Tab Isolation:
PASS

Customer Cancellation:
PASS

Request/Calendar:
PASS (HUMAN-PACK → calendar 2026-09-02 10:00)

State Machine:
PASS

Public AI Regression:
PASS

Operations Regression:
PASS

Autonomous Regression:
PASS

npm test:
PASS (2026-09-01)

npm run build:
PASS (2026-09-01)

P0 OPEN:
0 (isolated). Human defects HS-114/116/117 fixed in engine; not production-deployed.

P1 OPEN:
Live OpenAI naturalness / Browser Tab visual score — blocks CERTIFIED

PRODUCTION DEPLOYMENT:
NOT PERFORMED

FINAL VERDICT:

ARCHITECTURE FOR NATURAL CONVERSATION IS IMPLEMENTED:
THE MODEL RECEIVES A COMPACT RESPONSE PLAN, TOOL
OBSERVATIONS, AND INTERRUPTED-GOAL CONTEXT. DETERMINISTIC
LAYERS STILL OWN HS/HA/CALENDAR/CANCEL TRUTH.

LIVE BROWSER + OPENAI HUMAN-LIKE SPEECH WAS NOT EXECUTED
IN THIS SESSION (ISOLATED TESTS USED OPENAI_API_KEY="").
FALLBACK SPANISH REMAINS LESS NATURAL THAN THE TARGET.

THEREFORE THIS PHASE IS NOT CERTIFIED FOR GO-LIVE.

NO PRODUCTION DEPLOYMENT WAS PERFORMED.
===============================================================
```

---

## CURRENT ARCHITECTURE (pre-change, from audit)

Public turn was **deterministic-first**. OpenAI was **B) text formatter + tool caller** after `determineNextAction`, with many early returns (calendar dump, ops Q&A, memory Q&A, booking nudge, slot confirmation) that never reached the model.

Model: `OPENAI_CONCIERGE_MODEL` || `OPENAI_TEXT_MODEL` || **`gpt-4o`**. Temperature **0.5**. Timeout 28s, 2 retries. History: last **10** messages. Tools: `CONCIERGE_TOOLS`. Tool results already returned as `role=tool` when the LLM path ran — calendar dumps often skipped that path.

## ROOT CAUSES OF ROBOTIC BEHAVIOR (implementation, not guesses)

1. Calendar early-return with `formatAvailabilityResults` after the customer already asked for times.
2. Ops/memory/booking-nudge canned replies stealing mid-booking turns (no resume).
3. Post-LLM replacement of grounded Spanish with slot dumps / `Perfecto` templates.
4. “Una pregunta útil” interpreted as one database field (`firstMissingQuestion`).
5. Prompt duplication (policy + playbook + economy + ESTADO + planner + NEXT_ACTION).
6. Planner mirroring `nextAction` instead of answer-then-resume.
7. No style guard for repeated “Perfecto/Entendido”.
8. Known-fact echo of name+location+phone.

## NEW ARCHITECTURE

```
USER → perception + packed extraction
     → conversation objective (primary / interrupted / phase)
     → business state (HS/HA/readiness) [backend authority]
     → response plan (compact JSON for the model)
     → tool? execute → structured observation → back to model
     → natural Spanish (OpenAI when key present)
     → style + grounding validators
     → USER
```

When OpenAI is down: deterministic fallback still protects HS/HA/calendar/cancel. Less elegant, correct.

## OPENAI ROLE

Target: **A) semantic/reasoning agent for language**, not business truth.

Receives: persona/policy, compact ESTADO, RESPONSE_PLAN, optional GROUNDED_COMPANY_OR_MEMORY_TRUTH, CALENDAR_RESULT / tool observations, 10-turn history.

Does not: invent availability, invent HS/HA success, access other customers.

## BACKEND ROLE

Unchanged authority: HS identity, HA booking, slot revalidation, cancellation engine, calendar math, RBAC, outbox, Telegram, isolation.

## CONVERSATION GOALS

`src/lib/concierge/conversation-objective.ts` persists `primaryGoal`, `secondaryGoals`, `currentTopic`, `interruptedGoal`, `pendingBusinessAction`, `customerQuestion`, `conversationPhase`.

Planner `ANSWER_THEN_RESUME` when a question interrupts an active job.

## MULTI-INTENT

Perception adds `ASK_GENERAL_QUESTION` / `CONTINUE_BOOKING` secondary intents. Packed extraction still pulls name, location, unit, phone, date preference from one message. SET-B: Irving / Edison Park / 3A / phone extracted; nextAction does not re-ask name.

## INTERRUPTIONS

Intake questions no longer require offered slots to be “interruptions”. Objective stack + response plan `resumeAfterAnswer`. Fallback without OpenAI appends a short resume via `resumeAfterInterruption` (no full slot dump). Ops Q&A no longer asks permission to check calendar.

## CORRECTIONS

Unit: “Perdón, es 3B.” via packed extraction + contradiction engine. Last explicit fact wins. No new HS.

## REFERENCE RESOLUTION

Existing `referential-resolver` (esa/la primera/horario). Ambiguity still must not guess across multiple HS/HA.

## MEMORY

Existing customer memory + truthful memory Q&A. With OpenAI, memory/ops truth is injected as grounded observation for natural phrasing instead of stealing the turn. Must not feel creepy; no “según mis registros” added.

## QUESTION EFFICIENCY

`ASK_IDENTITY` when name **and** phone missing after location/service: one combined question. Policy: useful ask ≠ one DB field.

## TOOL LOOP

`formatToolObservation` wraps tool JSON (`requested`, `requestedAvailable`, `alternatives`). Calendar query still runs tool-first when the user asked for times. If API key present, the model speaks from the observation instead of a canned dump.

## RESPONSE GROUNDING

`validateNaturalResponse` + `repairNaturalResponse`: unsupported commitments, known-fact re-asks, stale service, internal terminology. Booking/availability integrity layers kept.

## STYLE

`applyNaturalStyleGuard`: strip repeated Perfecto/Entendido openings (no synonym roulette). Compress name+location+phone echoes. Slot confirmation no longer starts with “Perfecto,”.

## LONG CONVERSATION / REFRESH / TWO TAB

50+ filler turns: service stayed `ac`, no locksmith drift. Two conversationIds isolated. Refresh hydrate already certified (GET `/api/concierge/chat`); not re-opened as Chromium this session.

## 30 CONVERSATIONS

Sets A–O (30 distinct scripts) via `conciergeTurn` with isolated `DATA_DIR` and **empty OpenAI key** (fallback path). **30/30 PASS** for business/extraction/isolation/injection.

**Not** 30 live Chromium tabs with gpt-4o. That is why STATUS is NOT CERTIFIED.

## 50 UNSEEN PARAPHRASES

51 utterances (word order, typos, brevity, questions, cancel, noise). Semantic hit **51/51**.

## A/B RESULTS

No live A/B against production gpt-4o chats. Structural A/B: calendar/ops no longer steal the LLM turn when a key is present; combined identity ask vs one-field phone-then-name.

## LATENCY / TOKENS

Without OpenAI: ~4–15ms/turn in campaign. With OpenAI: still **one** `chat.completions` loop, max **3** rounds (tools). Temperature **0.5**. Model **unchanged** (`gpt-4o` default). Prompt ESTADO compacted; playbook+economy retained for safety.

## MODEL CONFIGURATION FINDINGS

| Item | Finding |
| --- | --- |
| Model | `gpt-4o` default — **not changed** (no live naturalness A/B to justify a swap) |
| Temperature | 0.5 — appropriate for grounded ops speech |
| Max output | unset (API default) |
| Timeout | 28s |
| Retry | 2 × 600ms |
| Fallback | `fallbackReply` + certified engines |

## REGRESSIONS

`npm test` PASS including cancellation, request/calendar, state machine, public AI v2/v3/v3.1, ops, autonomous, isolation, adversarial.

`npm run build` PASS.

## HUMAN TESTING DEFECT (P1) — EXPLORATORY QUESTION MUST NOT CREATE HS

**STATUS OF DEFECT:** FIXED in isolated engine tests. **NOT production-deployed.** Certification remains **NOT CERTIFIED**.

**Severity:** **P1-HIGH** (not P0). An informational visitor created a real operational folio. `createEarlyRequest` dispatches Telegram / email / n8n outbox (`service_request.created`) with no further validation. It does **not** auto-create HA or book a visit.

**Evidence (production human test after DB wipe):**

- User: `Hola quiero uns ervicios que me ofreces?`
- System created **HS-2026-000114** and showed **Solicitud registrada**
- Conversational answer correctly listed services (OpenAI) while the backend had already mutated Operations

**Root cause (not a missing phrase):**

1. `applyPackedExtraction` copied any utterance longer than 12 characters into `state.problem` (including catalog questions and typos such as `uns ervicios`).
2. `hasValidServiceIntent` treated `problem.length >= 8` **or** any detected playbook id as enough to open HS — generic “servicio” / long questions satisfied the gate.
3. `ensureActiveServiceRequest` ran in `conciergeTurn` **after extraction and before** cognitive understanding / OpenAI. Pipeline was: message → copy as problem → CREATE HS → then ask the model what the customer meant.
4. Perception mapped `detectServices(text).length && !primaryService` → `REQUEST_SERVICE`, so a capability question that mentioned a trade (e.g. “¿Hacen pintura?”) was treated as a job.
5. `GENERAL_QUESTION` required exact verbs `ofrecen|hacen|…` and a `?`. `ofreces` (tú) and “qué servicios” did not classify as informational.

**Architectural fix:**

- New speech-act module `src/lib/concierge/actionable-intent.ts` (`classifyActionableServiceIntent`): catalog / capability / coverage / price-exploration vs need / problem / visit / mixed. **No phrase table** for the failing sentence.
- `hasValidServiceIntent(state, userText)` requires actionable intent on **this turn**.
- Packed extraction does not persist catalog utterances as `problem` and does not stick a job `primaryService` from an informational question.
- `ensureActiveServiceRequest` and `create_or_update_lead` refuse informational-only turns (no HS, no HA, no folio announce).
- Mixed turns (“¿Hacen plomería? Tengo una fuga y necesito que vengan”) remain actionable.

**Isolated evidence after fix:** `scripts/natural-conversation-explore.ts` — EXPLORE-01..10 + 22 paraphrases; informational HS/HA delta = 0; actionable HS delta = 1 with idempotency; real defect utterance delta = 0.

## P0 / P1

P0 = 0 (injection no longer creates HS before deny; foreign HS cancel still gated; cancel+reference no longer creates replacement HS in isolated tests).  
P1 catalog→HS = **FIXED isolated**. Cancel-ref P0 = **FIXED isolated**. Live robotic speech under OpenAI remains **unscored**.

## HUMAN ADVERSARIAL DEFECT (P0) — CANCEL + EXPLICIT HS MUST NOT CREATE HS

**STATUS OF DEFECT:** FIXED in isolated engine tests. **NOT production-deployed.** Certification remains **NOT CERTIFIED**.

**Severity:** **P0**. The customer named an existing folio to cancel and preserve the other. The system created an unsolicited third HS, switched service context backwards, and failed the cancellation.

**Real conversation** (`d36c5905-cd28-4023-a5b5-96e994151809`, backup `/opt/backups/homestead-cleanup-20260901-042422/homestead.sqlite`):

| Folio | created_at | service | status at freeze | linked HA |
| --- | --- | --- | --- | --- |
| HS-2026-000114 | 2026-09-01T03:54:35.020Z | ac | NEW (never cancelled) | HA-7265c6ae 2026-09-01 15:00 RESCHEDULED |
| HS-2026-000115 | 2026-09-01T04:20:11.696Z | plumbing | NEW | HA-b32356d9 2026-09-01 12:00 CONFIRMED |
| HS-2026-000116 | 2026-09-01T04:22:12.707Z | ac | NEW | none |

HS-116 `message` is literally `cancela la HS-2026-000114 la otra dejala activa`. `problem_summary` is the same cancel utterance. Event `REQUEST_FOLIO_CREATED` at 04:22:15.798Z — **before** any `service_request.cancelled`. Outbox: `service_request.created` for 116; **no** cancelled event for 114. Live DB was later wiped for prod tests; rows remain in that backup (not deleted as forensic evidence).

**Execution order that created HS-116:**

1. Conversation active context = plumbing / HS-115 (last booking).
2. `aliasHits("ac")` matched the prefix of **`activa`** (no trailing word boundary).
3. `resolvePrimaryFromMessage` → `ac`; `detectNewTransactionSignal` → true; `reconcileTransactionState` **cleared `activeLeadId` and `appointmentId`**.
4. `detectCustomerCancellationIntent` then saw no HS/HA → kind **NONE** (explicit folio was extracted but ignored). The cancel interceptor did not run.
5. `detectConversationTransition`: `ABANDON_RE` matched `cancela` + false `ac` → **SWITCH_SERVICE** plumbing→ac. Ack: “Claro, dejamos lo de la plomería. Te ayudo con el aire acondicionado.” `abandonedRequestId` empty because step 3 already cleared the lead.
6. `classifyActionableServiceIntent` treated the cancel utterance as `declarative_trade_request` because it “detected” ac.
7. `ensureActiveServiceRequest` created **HS-2026-000116** and announced `requestFolioIntro`.
8. Planner goal `CHANGE_SERVICE`. LLM later attempted `cancel_service_request` and failed (“Parece que hubo un problema…”).

Same architectural class as the catalog P1: **business mutation before the speech act is final.** Referencing an existing HS was treated as new service intent.

**Architectural fix (not a sentence patch):**

- `classifyExistingRequestOperation` establishes CANCEL / preserve / reschedule / status **before** reconcile, switch, and `ensureActiveServiceRequest`.
- Explicit HS + cancel verb = `CANCEL_REQUEST` even when the conversation also has an HA (no cita-vs-solicitud ambiguity).
- A cancel/preserve clause and an explicit new-job operator are **split**. Trade tokens *before* `créame otra` / `abre una` are referents. Only the remainder may CREATE. Full-text `resolvePrimaryFromMessage` is never used as a fallback for the new-job side (that was creating AC from “cancela la del aire y créame otra para pintura”).
- `CANCEL_REQUEST` does not `SWITCH_SERVICE` the preserved conversation. Independent new work runs after successful cancel, without abandoning the other live HS.
- Failed specific referents (`la 114`, `la del aire`, `esa`, ordinals) do **not** fall back to `activeLeadId` (that cancelled plumbing when short-folio match failed).
- Short folio identity is numeric on the last 6 digits (`la 114` = `HS-2026-000114`), with `la|el` + 2–6 digits.
- Short aliases of **2 characters** require a trailing word boundary (`ac` ≠ `activa`). Stems of 3–4 characters (`plom` → plomería) still match as prefixes.
- `detectNewTransactionSignal` does not fire on cancel/reschedule even when a later new-job operator exists. Premature reconcile must not wipe targeting state.

**Isolated evidence after fix:** CANCEL-REF-01..12 PASS (including REF-07 appointment-only, REF-10 cancel+explicit new painting HS, human production utterance), 30+ paraphrases, catalog explore regression, double-cancel idempotency. `service_requests_created_delta = 0` on preservation cases; REF-10 delta = 1 painting HS.

## HUMAN DEFECT (P0/P1) — PREMATURE HS-117 + PACKED FACT LOSS

**STATUS OF DEFECT:** FIXED in isolated engine tests. **NOT production-deployed.** Certification remains **NOT CERTIFIED**.

Same architectural class as HUMAN-01 (catalog→HS-114) and HUMAN-02 (cancel-ref→HS-116): **business mutation / next-ask before final semantic resolution.**

### 1. Root cause — premature HS creation (HS-2026-000117)

Unscripted utterance: `seme danio algo debajo del fregador`

**Code-level create path (before this change):**

1. Message received as a non-question statement.
2. `detectServices` inferred **plumbing** from the existing playbook alias `fregador` (category inference ≠ authorization).
3. `classifyActionableServiceIntent` treated any trade in a declarative statement as CREATE (`trades.length > 0 && !interrogative`, even without a visit/need operator). Reason: `declarative_trade_request`.
4. `hasValidServiceIntent` → true.
5. `ensureActiveServiceRequest` ran in `conciergeTurn` **before** diagnostic conversation; INSERT `service_requests`; outbox `service_request.created`.
6. `requestFolioIntro` injected `Listo, ya abrí tu solicitud HS-…`.
7. Planner `ASK_LOCATION`.

A problem mention was a form trigger. `se me esta` also sat in `NEED_OPERATOR`, so symptom frames were incorrectly ACTIONABLE.

**After:** CREATE only if `actionability` is `ACTIONABLE` or `EXPLICIT`. PROBLEM_MENTION / DIAGNOSTIC / catalog / price → no HS. Category may still be inferred. Existing HS is enriched, not duplicated. Explicit new-job operators (`créame otra para pintura`) remain authorized (CANCEL-REF-10).

### 2. Root cause — packed-message fact loss / known-fact re-ask

Unscripted later turn:  
`Sí, soy Irving Corro, mi número es 65242345. Si pueden venir mañana como a las 10 de la mañana sería perfecto porque la fuga está empeorando.`

**Not** “stopped extracting after phone.” `parseNaturalDateTime` / `parseClock` already resolved Panama `mañana` + hedge clock → `HH:MM`.

**Code-level re-ask path:**

1. `fallbackReply` generic playbook: `hasPhone && hasLocation` → canned `Gracias, ya tengo lo esencial. ¿Qué día y hora te conviene para la visita?` without testing known schedule.
2. `contactPreference` could write a window phrase onto `preferredTime`, defeating `hasRequestedExactWhen`.
3. Bare-location `lastAskedField` could store a whole sentence as `location`.
4. `NEW_NEED` matched bare `ahora`, so leak-worsening turns cleared `activeLeadId`.

**After:** extract all facts every turn; pending question is not an extraction filter; clock hedges kept; `originalWhenExpression` + `resolvedLocalDate` stored; fallback/nextAction/validator refuse slot re-ask when exact when is known; calendar query is the next step.

### 3. Before / after architecture

```
BEFORE: mention/trade → ensureActiveServiceRequest INSERT → ask next form field
AFTER:  speech-act actionability → CREATE only ACTIONABLE|EXPLICIT
        → extract ALL facts → persist → recompute → ask only unknown OR calendar
```

OpenAI interprets. Backend validates. Tools execute. DB/calendar are truth.

### 4. Forensic traces (isolated engine, OpenAI off, 2026-09-01)

**INTENT-01 / HUMAN-VAGUE** `seme danio algo debajo del fregador`

| Step | Result |
| --- | --- |
| semantic extraction | problem mention; plumbing context possible |
| service inference | plumbing (alias) ≠ authorization |
| actionability | POSSIBLE / hold |
| planner | CONTINUE `understand_need_before_request` |
| ensureActiveServiceRequest | no INSERT |
| DB / outbox | HS delta 0 |
| composition | diagnostic continue; no folio |

**HUMAN-PACK** after actionable leak + zone:

| Fact | Persisted |
| --- | --- |
| name | Irving Corro |
| phone | VALID |
| preferredDate | 2026-09-02 (America/Panama +1 from 2026-09-01) |
| preferredTime | 10:00 |
| discarded | none of the above |
| planner | calendar query → CONFIRM_OR_BOOK |
| re-ask día/hora | 0 |

### 5–9. Tests / paraphrases / browser / regression

- INTENT-01..12; PACK-01..05; 50 intent paraphrases; 30 packed paraphrases
- HUMAN-01 catalog and HUMAN-02 cancel-ref green
- Anti-patch: no `seme danio` / packed Irving sentence / HS-117 in production intent module
- Live Chromium Browser Tab **not executed** (engine substitute: `conciergeTurn`, `OPENAI_API_KEY=""`)
- `npm test` PASS; `npm run build` PASS

### 10–11. Scores / P0 / P1

Header box. Isolated remaining P0/P1 for these two failures = **0**. Live naturalness still blocks CERTIFIED. **No production deploy.**

## FILES CHANGED (this phase)

2026-09-01 conversation-first threshold + packed facts (in addition to prior natural-conversation files):

- `src/lib/concierge/actionable-intent.ts` — PROBLEM_MENTION / DIAGNOSTIC vs ACTIONABLE|EXPLICIT; authorized new-job remainder
- `src/lib/concierge/conversation-next-action.ts` — understand_need_before_request; known-when rewrite
- `src/lib/concierge/packed-extraction.ts` — all-facts extract; no preferredTime clobber; short bare location
- `src/lib/concierge-datetime.ts` — hedge clocks + `de la mañana`
- `src/lib/concierge-tools.ts` — `originalWhenExpression` / `resolvedLocalDate`
- `src/lib/concierge-engine.ts` — fallback honors schedule; ADD second HS when actionable
- `src/lib/concierge/service-request-lifecycle.ts` — enrich existing HS; softer folio intro
- `src/lib/concierge/service-transition.ts` — problem mention ≠ switch; refine/switch cues preserved
- `src/lib/concierge-transaction.ts` — `ahora`/`mejor` no longer false new transactions
- `src/lib/concierge/playbook-engine.ts` — urgency from worsening
- `src/lib/concierge/turn-intelligence.ts` / `natural-response-validator.ts` — slot re-ask
- `scripts/natural-conversation-intent-pack.ts` (new)
- `scripts/natural-conversation-explore.ts` — INTENT-01..12; P-13/P-14 no HS
- `scripts/test-natural-conversation-engine.mjs`
- this certification

Prior files (still listed):

New:

- `src/lib/concierge/conversation-objective.ts`
- `src/lib/concierge/response-plan.ts`
- `src/lib/concierge/natural-style.ts`
- `src/lib/concierge/natural-response-validator.ts`
- `src/lib/concierge/tool-observation.ts`
- `scripts/natural-conversation-behavior.ts`
- `scripts/natural-conversation-paraphrases.ts`
- `scripts/natural-conversation-campaign.ts`
- `scripts/natural-conversation-explore.ts`
- `scripts/test-natural-conversation-engine.mjs`
- `src/lib/concierge/actionable-intent.ts`
- `src/lib/concierge/existing-request-operation.ts`
- `src/lib/concierge/lexical-match.ts`
- `docs/AUDIT/HOMESTEAD-NATURAL-CONVERSATION-ARCHITECTURE-AUDIT.md`
- `docs/AUDIT/HOMESTEAD-NATURAL-CONVERSATION-HUMAN-LIKE-CERTIFICATION.md`

Wired:

- `src/lib/concierge-engine.ts`
- `src/lib/concierge-knowledge.ts` (prompt `hs-concierge-v3.2-nc`, lineage `hs-concierge-v3.1-he`)
- `src/lib/concierge/cognitive-turn.ts`
- `src/lib/concierge/homestead-planner.ts`
- `src/lib/concierge/conversation-next-action.ts`
- `src/lib/concierge/conversation-perception.ts`
- `src/lib/concierge/user-goals.ts`
- `src/lib/concierge/ai-observability.ts`
- `src/lib/concierge/operations-qa.ts`
- `src/lib/concierge/packed-extraction.ts`
- `src/lib/concierge/service-request-lifecycle.ts`
- `src/lib/concierge/service-transition.ts`
- `src/lib/concierge-tools.ts`
- `src/lib/concierge-turn-routing.ts`
- `src/lib/concierge/contradiction-engine.ts`
- `src/lib/concierge/slot-state.ts`
- `src/lib/concierge/calendar-action.ts`
- `src/lib/concierge/service-playbooks.ts` (catalog aliases only)
- `package.json` (test prepend)

## DEPLOYMENT STATUS

**NOT PERFORMED.** Production remains the previously stabilized release. Do not deploy this conversational-engine change until the owner reviews live OpenAI browser conversations.

## WHY NOT CERTIFIED

Hard gate **NATURALNESS >= 9** requires real Browser Tab conversations with the model generating Spanish. This session certified the **engine and business invariants** in isolation with OpenAI disabled. Fallback replies are still more mechanical than the target concierge.

## RECOMMENDED NEXT STEP (owner)

1. Independent review of this cert + architecture audit.  
2. Isolated local run with `OPENAI_API_KEY` and 30 Chromium conversations (sets A–O), scoring the human rubric.  
3. Only then consider production deploy — not before.
