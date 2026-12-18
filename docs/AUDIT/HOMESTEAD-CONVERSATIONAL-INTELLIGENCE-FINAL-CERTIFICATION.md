# HOMESTEAD CONVERSATIONAL INTELLIGENCE — FINAL CERTIFICATION

**SUPERSEDED** for the god-level addendum by  
`docs/AUDIT/HOMESTEAD-CONVERSATIONAL-INTELLIGENCE-GOD-LEVEL-FINAL-CERTIFICATION.md`  
This file is retained as historical evidence.

DATE: 2026-09-01 America/Panama  
ENVIRONMENT: local workspace `C:\Proyectos\HOMESTEAD SERVICES` (Windows), `OPENAI_API_KEY` empty in isolated suites  
GIT HEAD (committed): `dbb7f1faaca31396684df1bc04dc43e7b23347a3`  
WORKING TREE: additional conversational-intelligence work uncommitted on top of HEAD  
PRODUCTION DEPLOYMENT: **NOT PERFORMED**

```
===============================================================
HOMESTEAD AI — CONVERSATIONAL INTELLIGENCE FINAL
===============================================================

STATUS:
NOT CERTIFIED

REASON:
Hard gates requiring live Chromium Browser Tab × 30 with gpt-4o
naturalness ≥ 9 were not executed. OpenAI still composes after
INSERT. Isolated conciergeTurn suites cannot yield CERTIFIED.
===============================================================
```

## 1. STATUS

**NOT CERTIFIED**

No “mostly certified” claim. P0 certification gates remain open (live browser, live naturalness, OpenAI-before-language-on-CREATE). Isolated A–D and speech-act gates are green.

## 2. DATE

2026-09-01, America/Panama.

## 3. ENVIRONMENT

- Local Node/Next.js app; isolated `DATA_DIR` temp sqlite per suite
- `AI_CONCIERGE_DRY_RUN=true` in conversational suites
- Automation/Telegram dispatch disabled in those suites
- No production DB mutation, no VPS restart, no DNS change

## 4. GIT HEAD

Committed: `dbb7f1faaca31396684df1bc04dc43e7b23347a3`  
`fix(concierge): block catalog questions from creating HS; ship natural conversation and cancellation engines`

## 5. ARCHITECTURE BEFORE

Documented from code in `docs/AUDIT/HOMESTEAD-CONVERSATIONAL-INTELLIGENCE-FINAL-ARCHITECTURE-AUDIT.md`.

Incoming message → API `src/app/api/concierge/chat/route.ts` → `conciergeTurn` (`src/lib/concierge-engine.ts`).

Historical failure class: **keyword/service detection → actionable=true → `ensureActiveServiceRequest()` INSERT → then OpenAI phrasing**. Pending question could filter extraction. Existing HS service category could be re-read as new user intent (`activa` ⊂ `ac`).

## 6. ROOT CAUSES

Shared class: **premature business mutation / next-ask before final speech-act resolution.**

| ID | Human failure | Mechanism |
| --- | --- | --- |
| A | Catalog/typo created HS-114 | Long utterance / generic “servicio” copied to `problem`; weak `hasValidServiceIntent` |
| B | Cancel 114 created HS-116 | `ac` matched prefix of `activa`; `detectNewTransactionSignal`; SWITCH; INSERT |
| C | Vague sink created HS-117 | Declarative trade statement = CREATE |
| D | Packed facts re-asked day/time | `lastAskedField` / fallback asked slot despite extracted Panama when |

## 7. ARCHITECTURE AFTER

Reuse, not a parallel engine.

1. Load authorized conversation + customer memory (read-only)
2. Existing-request speech-act (`classifyExistingRequestOperation`) — cancel/preserve/status/reschedule **block CREATE**
3. Packed extraction of **all** facts (pending question is not a filter)
4. `classifyActionableServiceIntent`: NONE / POSSIBLE / ACTIONABLE / EXPLICIT
5. `determineNextAction` + `runCognitiveTurn` (perception/planner) **before** INSERT
6. `ensureActiveServiceRequest` only if CREATE authorized
7. Calendar world-truth
8. Grounded request-history / ops / memory
9. OpenAI `completeTurn` for language + tools (when key present)
10. Validators: commitments, known-fact re-ask, booking integrity

CREATE remains **backend-validated**. OpenAI does not INSERT.

## 8. FILES CHANGED

Production (this final pass and prior uncommitted intelligence work):

- `src/lib/concierge-engine.ts` — pre-mutate cognitive; grounded request history
- `src/lib/concierge/customer-memory.ts` — `answerAuthorizedRequestHistory`
- `src/lib/concierge/existing-request-operation.ts` — CHECK_STATUS regex
- `src/lib/concierge/conversation-perception.ts` — CHECK_STATUS from existing-op
- `src/lib/concierge/actionable-intent.ts`, `packed-extraction.ts`, `conversation-next-action.ts`, `service-request-lifecycle.ts`, `service-transition.ts`, `concierge-transaction.ts`, `concierge-datetime.ts`, `lexical-match.ts`

Tests/docs:

- `scripts/natural-conversation-intent-pack.ts`
- `scripts/natural-conversation-final-eval.ts`
- `scripts/natural-conversation-blind.ts`
- `scripts/natural-conversation-explore.ts`
- `scripts/cancel-ref-paraphrases.ts`
- `scripts/test-natural-conversation-engine.mjs`
- `docs/AUDIT/HOMESTEAD-CONVERSATIONAL-INTELLIGENCE-FINAL-ARCHITECTURE-AUDIT.md`
- `docs/AUDIT/HOMESTEAD-CONVERSATIONAL-INTELLIGENCE-FINAL-CERTIFICATION.md`
- `docs/AUDIT/HOMESTEAD-NATURAL-CONVERSATION-HUMAN-LIKE-CERTIFICATION.md`

## 9. OPENAI ROLE

**Should:** semantic interpretation, multi-intent, references, natural composition, tool choice.

**Actual with key:** `completeTurn` gpt-4o (or `OPENAI_CONCIERGE_MODEL` / `OPENAI_TEXT_MODEL`), temperature 0.5, 28s, 2 retries, `CONCIERGE_TOOLS`, last 10 messages. Runs **after** authorized INSERT.

**Actual in certified suites:** key empty — fallback Spanish. Naturalness ≥ 9 **not scored**.

OpenAI never gets SQL. Malformed model output cannot CREATE unless the deterministic classifier already authorized CREATE.

## 10. DETERMINISTIC BACKEND ROLE

Speech-act CREATE/CANCEL/CHECK_STATUS, HS/HA identity, calendar truth, tenant/customer scope, idempotency, outbox, RBAC for operations AI, response commitment repair.

## 11. TOOL ARCHITECTURE

Existing `CONCIERGE_TOOLS` reused (`create_or_update_lead`, `check_availability`, `create_appointment`, `cancel_service_request`, `get_customer_context`, …). No duplicate tool names added. `create_or_update_lead` gated by `hasValidServiceIntent`. Request-history answers use `getCustomerContextByPhone` (customer phone scope), not tenant-wide counts.

## 12. REQUEST CREATION POLICY

`probableServiceCategory ≠ authorizationToCreateServiceRequest`.

CREATE only ACTIONABLE | EXPLICIT. Catalog / capability / coverage / price / diagnostic / problem mention → no HS.

Natural language still creates: “necesito un plomero”, “necesito que vengan”, “quiero que revisen…”. No magic “autorizo HS” required.

Explicit multi-intent remainder: “cancela la del aire y créame otra para pintura” → cancel + exactly one painting HS.

## 13. MULTI-FACT EXTRACTION

`applyPackedExtraction` inspects the whole message. `lastAskedField` only for **bare** replies. Clock hedges (`como`, `tipo`, `alrededor de`, `a eso de`) kept. Null extract does not wipe known facts.

## 14. REFERENCE RESOLUTION

`resolveReferencedRequest`: full folio, short `la 114`, service selector with word boundary, ordinals, `la otra`, authorized pool only. Ambiguity → one clarification.

## 15. CANCELLATION

Existing `cancelServiceRequest` — no physical DELETE. Appointment-only vs request. Preserve constraint is not SWITCH/CREATE. Cancel interceptor before reconcile/switch/ensure.

## 16. CALENDAR

America/Panama. Exact slot first. Alternatives from real availability. No “te agendé” without HA persist (validator + engine). Unchanged identity rules.

## 17. MEMORY

`retrieveCustomerMemory` / `applyRetrievedMemory`: historical IDs not activated. Historical service ≠ current intent.

## 18. CONTEXT / INTERRUPTION

Objective stack (`interruptedGoal`). Ops/history/capability Q&A can `resumeAfterInterruption`. Isolated interruption matrix: no extra HS on coverage/hours/photo questions.

## 19. RESPONSE VALIDATION

`validateNaturalResponse` / `repairNaturalResponse`: unsupported commitments, known-fact re-ask (including slot), stale service, fake booking.

## 20. FAILURE INJECTION

Not re-run as a dedicated OpenAI 5xx/timeout campaign in this session. Prior architecture: empty key → fallback, no accidental CREATE from model failure. **Gap for CERTIFIED.**

## 21. CUSTOMER / TENANT ISOLATION

Campaign two-tab isolation. Injection deny. Foreign HS cancel not authorized. Public history answers are phone-scoped. Operations AI suites remain in `npm test`. **Live adversarial 30-tab browser isolation not run.**

## 22. CONCURRENCY

`tryBeginTurn` / `processing` / `stateVersion`. Two-tab engine isolation in campaign. **Live two-browser-tab UX not run.**

## 23. IDEMPOTENCY

Lifecycle reuses `activeLeadId`. Rapid 10× create/cancel/book **not re-executed as a live UI campaign this session.** Prior request/calendar/cancellation suites remain in `npm test`.

## 24. 50+ TURN TEST

Engine: `scripts/natural-conversation-campaign.ts` and `scripts/natural-conversation-final-eval.ts` (≥50 messages). Isolated, no gpt-4o. **Not a live Browser Tab 50-turn.**

## 25. BLIND / UNSEEN TEST

`scripts/natural-conversation-blind.ts` — prompts absent from production modules. Intent-pack ≥100 intent + ≥50 packed paraphrases. Cancel-ref ≥30. Interruption ≥30. Multi-service ≥30.

## 26. BROWSER 30-CONVERSATION EVIDENCE

**FAIL / not executed.** No Chromium visual 30 independent tabs with live OpenAI this session. Engine campaign (30 sets, empty key) is **not** a substitute under the hard gate.

## 27. MOBILE EVIDENCE

**FAIL / not executed.** 390×844 not verified in browser this session.

## 28. ANTI-CHEATING REVIEW

Production modules grepped: no `HS-2026-000114/115/116/117` in intent/engine/lifecycle; no `seme danio` / packed Irving sentence in `actionable-intent.ts`. Blind sentences must not appear in listed production files (enforced by blind script). `fregador` remains a playbook alias, not a CREATE trigger.

## 29. REGRESSION RESULTS

Required `npm test` includes public concierge, request/calendar, cancellation, operations AI, autonomous operations. See §30.

## 30. npm test

**PASS** (2026-09-01 local; includes public concierge, cancellation, operations AI, autonomous operations, request/calendar suites in `package.json` `test` script).

## 31. npm run build

**PASS** (`next build` Next.js 16.3.1, TypeScript finished, compiled successfully).

## 32. METRICS

| Metric | Isolated engine | Live browser+LLM |
| --- | --- | --- |
| Premature HS (catalog/vague) | 0 | not measured |
| Known-fact reask (packed) | 0 | not measured |
| Unsupported commitment | 0 (validator) | not measured |
| Duplicate HS (enrichment) | 0 | not measured |
| Wrong cancellation / replacement HS | 0 (cancel-ref) | not measured |
| Invented availability | 0 (no calendar speech without query) | not measured |
| Cross-customer leak | 0 (engine isolation) | not measured |

## 33. HUMAN-LIKE SCORES

| Score | Isolated | Required for CERTIFIED |
| --- | --- | --- |
| Semantic Understanding | 9 | ≥9 |
| Context Retention | 9 | ≥9 |
| Memory Correctness | 9 | ≥9 |
| Naturalness | 7 (fallback) | ≥9 **FAIL** |
| Relevance | 9 | ≥9 |
| Question Efficiency | 9 | ≥9 |
| Interruption Handling | 8–9 isolated | ≥9 |
| Correction Handling | 9 | ≥9 |
| Reference Resolution | 8–9 isolated | ≥9 |
| Multi-Intent | 9 | ≥9 |
| Tool Selection | n/a empty key | — |
| Tool Grounding | 10 policy | 10 |
| Business Correctness | 10 isolated speech-act | 10 |
| Customer Isolation | 10 engine | 10 |
| Idempotency | 10 lifecycle reuse | 10 |

## 34. P0 COUNT

**3**

1. Live 30 Browser Tab conversations not executed  
2. Live naturalness ≥ 9 (gpt-4o) not scored  
3. OpenAI still not the pre-INSERT semantic interpreter (`completeTurn` after CREATE)

## 35. P1 COUNT

**3**

1. Mobile 390×844 not evidenced  
2. Dedicated OpenAI/tool failure-injection campaign not re-run this session  
3. Live two-tab / rapid-click concurrency UX not evidenced

## 36. REMAINING RISKS

- Classifier will miss some unseen Spanish; without pre-INSERT OpenAI, those either under-create (safe) or, if operators fire wrongly, over-create
- SWITCH_SERVICE can still cancel an HS on the same turn as a genuine service change
- Fallback Spanish remains more form-like than a coordinator
- Forensic HS-114..117 must not be deleted; live prod may already lack rows

## 37. FINAL VERDICT

**NOT CERTIFIED**

Isolated speech-act / packed-fact / cancel-ref / request-history architecture is in place and must not be deployed as a substitute for the hard gates.

DEPLOYED: **NO**
