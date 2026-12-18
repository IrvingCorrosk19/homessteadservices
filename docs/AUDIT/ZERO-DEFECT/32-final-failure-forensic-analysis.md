# 32 — Final failure forensic analysis

DATE: 2026-09-01 America/Panama  
PRIOR RC (reported, not frozen): `dbb7f1faaca31396684df1bc04dc43e7b23347a3`  
WORKTREE AT ANALYSIS: dirty  
PRODUCTION CODE CHANGED FOR THIS DOCUMENT: **NO**  
DEPLOYED: NO

This file is required **before** any additional production-code modification.

Authority read:

- `docs/AUDIT/HOMESTEAD-CONVERSATIONAL-INTELLIGENCE-ZERO-DEFECT-FINAL-CERTIFICATION.md`
- `docs/AUDIT/ZERO-DEFECT/README.md`
- `scripts/god-level-holdout.ts`
- `scripts/god-level-hardening.ts`
- `scripts/zero-defect-invariants.ts`
- `src/app/api/concierge/chat/route.ts`
- `src/lib/concierge-engine.ts` (`conciergeTurn`, `completeTurn`)
- `src/components/concierge/ConciergeWidget.tsx`
- `src/lib/concierge-flags.ts`

---

## Central question

**WHY DOES THE ISOLATED ENGINE PASS WHILE THE REAL BROWSER/HUMAN APPLICATION FAILS?**

Traced answer (not a guess):

The previous FAIL marks for Holdout D/G/H/I/J, Browser Desktop/Mobile, and Final Human Journey were **not observed customer-runtime defects**. They were **hard gates that were not executed** (or only partially executed) against the real application path.

Additionally, several **PASS** isolated holdouts do **not** exercise the Browser orchestration layer.

Evidence:

1. Holdout A/B/C (`scripts/god-level-holdout.ts`) call **only** `authorizeConversationAction(...)`. They never call `POST /api/concierge/chat`, never set cookies, never hydrate via GET, never run `completeTurn`.
2. Holdout E/F in `scripts/zero-defect-invariants.ts` are **mostly gate-only**. A few later cases call `conciergeTurn` directly with `OPENAI_API_KEY=""`.
3. Isolated `conciergeTurn` suites force:
   - `process.env.OPENAI_API_KEY = ""` → `completeTurn` never runs
   - `process.env.AI_CONCIERGE_DRY_RUN = "true"`
   - isolated `DATA_DIR` temp sqlite
4. Browser path is:
   `ConciergeWidget.sendChatTurn` → `POST /api/concierge/chat` (`route.ts`) → `conciergeTurn` → (if key present) `completeTurn` → JSON → `applyTurnResponse` / `applySessionState`.
5. Refresh/hydration path exists only in Browser: `GET /api/concierge/chat` can call `clearActiveTransactionState` when offered slots are stale. Isolated suites never call GET.
6. API `catch` in `route.ts` swallows engine exceptions and returns a generic reply (`Puedo seguir registrando tu solicitud…`) without DB-delta verification. Isolated suites do not exercise this catch.
7. Isolated and Browser share the **same** `conciergeTurn` function **when** Browser reaches POST with a live session. The certified gate is therefore **reachable** from Browser, but **was not proven** there.

Category of the prior FAIL: **TEST HARNESS / EVIDENCE GAP**, not a traced live mutation bug.

This is **not** an accepted risk. It is an unclosed hard gate.

---

## Isolated vs Browser path map

| Stage | Isolated A/B/C/E | Isolated hardening A–D | Browser |
| --- | --- | --- | --- |
| Entry | `authorizeConversationAction` | `createConversation` + `conciergeTurn` | `ConciergeWidget.sendChatTurn` → `POST /api/concierge/chat` |
| File | `conversation-action-gate.ts` | `concierge-engine.ts` | `src/app/api/concierge/chat/route.ts` → `conciergeTurn` |
| Session | fabricated `empty()` state | `concierge-store` + isolated `DATA_DIR` | cookie `hs_cid` + optional `payload.conversationId` + GET hydrate |
| Prompt | none | `fallbackReply` (no key) | `completeTurn` if `.env.local` has `OPENAI_API_KEY` |
| Model | none | none | `OPENAI_CONCIERGE_MODEL` \|\| `OPENAI_TEXT_MODEL` \|\| `gpt-4o`, temp 0.5 |
| Tools | none | none (key empty) | `CONCIERGE_TOOLS` when key present |
| Planner | none (gate only) | `determineNextAction` + `runCognitiveTurn` **before** ensure | same inside `conciergeTurn` |
| CREATE HS | gate boolean only | `ensureActiveServiceRequest` after `CREATE_REQUEST` auth | same, after route wrapper |
| Calendar | not executed | rarely (no key, dry-run) | `check_availability` / `create_appointment` if key + dry-run policy |
| DB | none (A/B/C/E) | isolated sqlite | process `DATA_DIR` of the Next server |
| Feature flags | `OPENAI_API_KEY=""`, `AI_CONCIERGE_DRY_RUN=true` | same | `.env.local` (dry-run **defaults true** if unset: `isConciergeDryRun`) |
| Response | N/A | `fallbackReply` + validators | OpenAI or fallback + widget `applyTurnResponse` |
| UI | none | none | `ConciergeWidget` messages/cards/chips |

**Divergence that is justified:** isolated suites disable OpenAI and Telegram to avoid live side effects.

**Divergence that is not justified for CERTIFIED:** treating gate-only PASS as Browser PASS.

If Browser later bypasses `conciergeTurn`, that would be P0. Current route **does** call `conciergeTurn` (line 263). Photo path also calls `conciergeTurn` (`src/app/api/concierge/photo/route.ts`).

Contact form (`src/app/api/contact/route.ts`) still persists HS **outside** this firewall — out of conversational Browser widget scope, documented on the mutation map.

---

## Feature / OpenAI config parity

| Flag | Isolated tests | Typical Browser/dev |
| --- | --- | --- |
| `AI_CONCIERGE_ENABLED` | unset (enabled) | unset unless `.env.local` |
| `AI_CONCIERGE_DRY_RUN` | `"true"` | **default true if unset** (`concierge-flags.ts`) |
| `AI_CONCIERGE_CREATE_LEADS` | unset (allowed) | same unless env |
| `OPENAI_API_KEY` | `""` | often present in `.env.local` |
| `OPENAI_CONCIERGE_MODEL` | unused | gpt-4o default |
| `AUTOMATION_DISPATCH_ENABLED` | `"false"` | env-dependent |
| Semantic engine version | `hs-semantic-v4-zd` (same module) | same module |

There is **no** feature flag selecting a second conversational planner. Mixed-mode risk is **OpenAI on/off** and **dry-run notify**, not a second CREATE engine.

---

## UI mutation audit (read-only)

`ConciergeWidget.sendChatTurn` sends `{ message, conversationId, utm }` only. It does not send service, create, cancel, or booking commands. `applyTurnResponse` applies server JSON. Client does not independently INSERT HS.

Optimistic success strings are not prepended by the widget before the fetch returns. Loading uses `pending` only.

GET hydrate can clear stale slots (`clearActiveTransactionState`) — Browser-only state change vs isolated.

---

## P0 / P1 / P2 / P3 as previously numbered

| ID | Label from prior cert | What was actually observed |
| --- | --- | --- |
| P0 #1 | live Browser ×30 | **NOT RUN** |
| P0 #2 | live gpt-4o naturalness ≥ 9 | **NOT RUN** (suites emptied the key) |
| P0 #3 | live two-tab / concurrency UX | **NOT RUN** (engine `tryBeginTurn` busy only) |
| P1 #1 | mobile 390×844 | **NOT RUN** |
| P1 #2 | Holdout D human CX | **NOT RUN** |
| P1 #3 | Holdout H 75+ turns | **NOT RUN** |
| P2 #1 | Holdout I full failure injection | **PARTIAL** (empty-key path + busy lock) |
| P2 #2 | Holdout G 100 packed messages | **PARTIAL** (2 samples) |
| P3 | customer-facing paper-cuts | **UNVERIFIED** (no human sweep) |

---

## Failure records

Template fields filled. Where a live turn was never executed, ACTUAL = NOT EXECUTED. That is the defect class: **unclosed hard gate / harness parity**, not a traced wrong HS in Browser.

### TEST: Holdout D (customer experience)

INPUT: ≥50 spontaneous human turns (required). None recorded.  
EXPECTED: understanding, naturalness, no robotic reask, no unnecessary HS, no contradiction.  
ACTUAL: NOT EXECUTED.  
PRIOR STATE / SEMANTIC / FACTS / REFS / PLAN / POLICY / TOOLS / DB / UI: n/a (no turn).  
ROOT CAUSE: no human CX holdout runner; isolated suites do not score naturalness with gpt-4o.  
SEVERITY: P1 (prior numbering).  
AFFECTED LAYER: EVALUATION / HUMAN.  
CLASSIFICATION (D): cannot classify semantic vs grammar — no transcript.

### TEST: Holdout G (packed facts)

INPUT: ≥100 unseen 2–7 fact messages on **runtime** path.  
EXPECTED: critical fact recall; no known-fact reask; HS only if actionable.  
ACTUAL: 2 packed samples via `conciergeTurn` in invariants + HUMAN-D in hardening. Not 100. Not API. Not Browser.  
PRIOR STATE: empty conversation, isolated sqlite.  
SEMANTIC RESULT (HUMAN-D sample): CREATE authorized after “Tengo una fuga y necesito que vengan.”  
FACT EXTRACTION: name/phone/date/time present in isolated state after packed message.  
REFERENCE RESOLUTION: n/a.  
ACTION PLAN: CREATE then CONTINUE/ASK.  
POLICY RESULT: CREATE allowed.  
TOOL CALL: none (no OpenAI key).  
TOOL RESULT: n/a.  
DB BEFORE: 0. DB AFTER: +1 HS on first actionable turn (isolated).  
CONVERSATION STATE: preferredDate/Time set in isolated HUMAN-D.  
UI RESULT: none.  
ROOT CAUSE: evaluation incomplete; **fact-loss stage in Browser unknown because Browser packed path was not traced**. Isolated extraction did not lose facts.  
SEVERITY: P2.  
AFFECTED LAYER: EVALUATION (possible later: merge/hydrate if Browser fails).

### TEST: Holdout H (long context ≥75 turns ×5)

INPUT: 5 conversations ≥75 turns.  
EXPECTED: structured state / DB win; no stale-context mutation.  
ACTUAL: NOT EXECUTED at required length. Prior campaign used shorter engine loops with empty key.  
ROOT CAUSE: suite not written/run.  
SEVERITY: P1.  
AFFECTED LAYER: EVALUATION / STATE (unproven at 75).

### TEST: Holdout I (failure recovery)

INPUT: OpenAI timeout, malformed output, DB fail, calendar fail, outbox fail, retry, restart.  
EXPECTED: no false mutation, no success claim.  
ACTUAL: PARTIAL — empty `OPENAI_API_KEY` exercises fallback, not timeout-after-commit; `tryBeginTurn` busy tested; `isTestInjectionActive` exists but full matrix not run on API.  
ROOT CAUSE: incomplete injection on real route.  
SEVERITY: P2.  
AFFECTED LAYER: RECOVERY / API catch.

### TEST: Holdout J (concurrency)

INPUT: double submit, two tabs, cancel vs book.  
EXPECTED: one logical HS/HA; no zombie.  
ACTUAL: isolated `Promise.all` two `conciergeTurn` → one `busy`. Widget has `pendingRef` (client lock) but two tabs each have their own ref; server `tryBeginTurn` is the authority. Two-tab Browser **NOT RUN**.  
ROOT CAUSE: client lock ≠ cross-tab; server lock unproven in Browser.  
SEVERITY: P0 #3.  
AFFECTED LAYER: CONCURRENCY / SESSION.

### TEST: Browser Desktop

INPUT: required catalog / vague / actionable / packed / book / reschedule / two services / list / cancel-preserve / status.  
EXPECTED: same deltas as isolated A–D + cards match DB.  
ACTUAL: NOT EXECUTED.  
ROOT CAUSE: no Browser campaign in this RC.  
SEVERITY: P0 #1.  
AFFECTED LAYER: INTEGRATION / UI.  
NOTE: Route calls `conciergeTurn`. Bypass of the gate is **not** evidenced. Absence of Browser proof **is** evidenced.

### TEST: Browser Mobile 390×844

INPUT: same backend path, mobile viewport.  
ACTUAL: NOT EXECUTED.  
ROOT CAUSE: no viewport run.  
SEVERITY: P1 #1.  
AFFECTED LAYER: UX / MOBILE.

### TEST: Final Human Journey

INPUT: unscripted full journey.  
ACTUAL: NOT EXECUTED.  
ROOT CAUSE: no post-freeze human transcript.  
SEVERITY: P0/P1 (human gate).  
AFFECTED LAYER: HUMAN.

### TEST: P0 #2 live naturalness

INPUT: 30 Browser conversations scored ≥9 with gpt-4o.  
ACTUAL: NOT EXECUTED; isolated path **forces key empty**, so it cannot certify the OpenAI response composer.  
ROOT CAUSE: harness uses easier semantic conditions (no model) than Browser (model + tools).  
SEVERITY: P0.  
AFFECTED LAYER: OPENAI CONFIG PARITY / RESPONSE.

---

## Original human failures A–D (isolated only)

| ID | Input | Expected | Isolated actual | Browser actual |
| --- | --- | --- | --- | --- |
| A | catalog/typo offer question | HS Δ=0 | PASS (`god-level-hardening`) | NOT RUN |
| B | cancel one / preserve other | cancel target, +0 HS | PASS (cancel-ref / F) | NOT RUN |
| C | vague sink | no HS | PASS HUMAN-C | NOT RUN |
| D | packed name+phone+when | facts kept, no when reask | PASS HUMAN-D | NOT RUN |

---

## API catch (latent, not reproduced this session)

FILE: `src/app/api/concierge/chat/route.ts` POST `catch`.

If `conciergeTurn` throws **after** a committed write, the client can see a generic “seguir registrando” reply while DB already changed. Isolated tests do not throw after INSERT. **Not marked FIXED.** Treat as Holdout I candidate. No production change in this analysis step.

---

## What must happen next (not done in this file)

1. Close P0 by **running** real `POST /api/concierge/chat` + Browser, not by rewriting the gate.
2. Do not freeze `dbb7f1faaca31396684df1bc04dc43e7b23347a3`.
3. Preserve this analysis if later runs find a **different** live root cause.

---

## LIVE BROWSER TRACE (after this analysis file existed)

DATE: 2026-09-01T22:55Z–23:11Z America/Panama  
SERVER: `npx next dev -p 3456` (also loaded `.env.local`; OpenAI key present)  
ROUTE: `POST /api/concierge/chat` → `conciergeTurn` → `completeTurn` (gpt-4o, ~2500ms)

### TEST: Browser catalog / P0 #2 naturalness (conversation `8a775b26` / prior `453f1969`)

INPUT: `¿Qué servicios ofrecen ustedes?`  
EXPECTED: catalog answer; HS Δ=0; no generic continue.  
ACTUAL FIRST LIVE TURN (`453f1969`, before boundary fix):

- SEMANTIC RESULT: `SERVICE_CATALOG_QUESTION`, actionability `NONE`, `deny_informational_only`
- FACT EXTRACTION: no service / no request
- ACTION PLAN: `ASK_GENERAL_QUESTION` / `ASK_SERVICE_CAPABILITY` / `CONTINUE`
- POLICY RESULT: CREATE denied
- TOOL CALL: none
- DB: no CREATE (ledger `hold`)
- UI RESULT: `Claro, sigamos con lo que me acabas de pedir. ¿Qué más necesitas contarme?`
- SERVER: `INCOMPATIBLE_RESPONSE_BLOCKED` `final_reply:STALE_SERVICE_SPEECH`

ROOT CAUSE (traced, not guessed):

OpenAI produced a real catalog list. `responseReferencesStaleService` treated catalog nouns (`interior` in “pintura interior”, `cerradura digital`) as lock-photo speech when **no service was active** (`service !== "locksmith"` is true for `""`). `validateResponseCompatibility` discarded the model reply. The engine replacement string hid the catalog answer.

A second producer, `answerOperationsQuestion`, treated bare `trabajan`/`atienden` as **hours** (`en qué trabajan` → lunes a sábado). Isolated suites empty `OPENAI_API_KEY`, so they never hit the stale-speech replacement; they only asserted HS+0.

AFFECTED LAYER: RESPONSE VALIDATOR + OPERATIONS QA (runtime boundary). Not the CREATE gate.

SEVERITY: P0 conversational (Browser/OpenAI path). Isolated engine CREATE still correct.

AFTER FIX (conversation `8a775b26`): same semantic `NONE|hold`; `RESPONSE_VALIDATED` pass; UI lists aire acondicionado and other services; no `INCOMPATIBLE_RESPONSE_BLOCKED`.

### TEST: Original human A in Browser

INPUT: `Hola quiero uns ervicios que me ofreces?`  
SEMANTIC: `SERVICE_CATALOG_QUESTION` `NONE|hold`  
UI: asks for more description; no request card / no CREATE ledger.  
BROWSER A (no HS): PASS (semantic). Reply is follow-up, not a second full catalog.

### Remaining unclosed in this recovery session

Browser C/D/B, mobile 390×844, two-tab, human sweep 50, final journey, Holdout A2–J2, three post-freeze `npm test` runs: **not completed**. Worktree dirty. No new RC SHA. API POST `catch` still latent.
