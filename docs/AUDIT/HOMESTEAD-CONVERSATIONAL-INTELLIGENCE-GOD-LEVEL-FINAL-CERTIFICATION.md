# HOMESTEAD CONVERSATIONAL INTELLIGENCE — GOD-LEVEL FINAL CERTIFICATION

SUPERSEDED for the zero-defect release gate by:

`docs/AUDIT/HOMESTEAD-CONVERSATIONAL-INTELLIGENCE-ZERO-DEFECT-FINAL-CERTIFICATION.md`

This file remains historical evidence. It is not the authority for that gate.

- `docs/AUDIT/HOMESTEAD-CONVERSATIONAL-INTELLIGENCE-FINAL-CERTIFICATION.md`
- `docs/AUDIT/HOMESTEAD-NATURAL-CONVERSATION-HUMAN-LIKE-CERTIFICATION.md`

Those files remain as historical evidence. They are not the authority for this addendum.

DATE: 2026-09-01 America/Panama  
ENVIRONMENT: local Windows workspace; isolated sqlite per suite; `OPENAI_API_KEY` empty in conversational tests  
GIT HEAD (committed): `dbb7f1faaca31396684df1bc04dc43e7b23347a3`  
WORKING TREE: uncommitted conversational firewall work  
PRODUCTION DEPLOYMENT: **NOT PERFORMED**

```
STATUS: NOT CERTIFIED
```

## 1. STATUS

**NOT CERTIFIED**

Hard gates requiring live Chromium ×30, mobile 390×844, three *untuned* holdouts after freeze, and gpt-4o naturalness ≥ 9 were not executed as a human Browser campaign.

Isolated engine/DB-delta suites for speech-act, firewall, A–D forensics, holdout A/B/C, npm test, and build are recorded below.

## 2–4. DATE / ENVIRONMENT / GIT HEAD

See header.

## 5–7. ARCHITECTURE BEFORE / ROOT CAUSES / AFTER

### Why HS-114 was created

Traced in code (not “probably”):

1. `hasValidServiceIntent` treated a long catalog/typo utterance (“Hola quiero uns ervicios que me ofreces?”) as a problem string (`problem.length` / generic `servicio`) and returned true.
2. `ensureActiveServiceRequest` INSERT ran **before** semantic CREATE authorization.
3. OpenAI then explained the catalog — language hid the mutation.

### Why HS-116 was created

1. User: cancel HS-114, preserve the other.
2. Lexical `ac` matched inside `activa`.
3. `detectNewTransactionSignal` / SWITCH treated DB service AIR as **new** user intent.
4. `ensureActiveServiceRequest` INSERT HS-116.

### Why HS-117 was created

1. Vague sink mention classified as declarative plumbing **CREATE** (`PROBLEM_MENTION` ≡ authorization).
2. INSERT before actionability threshold.

### Why packed facts re-asked day/time

1. `lastAskedField=phone` filtered extraction and/or `fallbackReply` asked slot when `preferredDate`/`preferredTime` were already parsed.

### BEFORE order

raw message → service heuristic → `ensureActiveServiceRequest` → DB INSERT → (optional) cognitive/OpenAI response

### AFTER order (actual names)

raw message  
→ load conversation (`conciergeTurn`)  
→ existing-request speech-act (`classifyExistingRequestOperation`)  
→ packed facts (`applyPackedExtraction`)  
→ `resolveTurnIntent` + `buildTurnActionPlan` + `runCognitiveTurn`  
→ `authorizeConversationAction("CREATE_REQUEST"|CANCEL|…)`  
→ `ensureActiveServiceRequest` / `cancelServiceRequest` / tools  
→ DB / calendar observation  
→ validators (`validateNaturalResponse`)  
→ reply

Proven in `src/lib/concierge/conversation-action-gate.ts` and callers listed in `docs/AUDIT/HOMESTEAD-CONVERSATIONAL-MUTATION-MAP.md`.

Safer conflict choice: if CANCEL + CREATE without explicit new-job operator, **CREATE is denied**. Multi-intent “cancela X y créame otra para pintura” remains allowed via `hasExplicitNewRequestOperator`.

## 8. FILES CHANGED (this addendum)

SEMANTIC: `actionable-intent.ts` (underspecified `necesito ayuda`; imperative `mandame`)  
ORCHESTRATION: `concierge-engine.ts`, `cognitive-turn.ts` (already), `conversation-action-gate.ts` (new)  
BUSINESS POLICY: `conversation-action-gate.ts`, `existing-request-operation.ts`, `service-request-lifecycle.ts`, `concierge-handoff.ts`, `service-transition.ts`  
TOOL: `concierge-tools.ts`  
STATE: `concierge-datetime.ts` (deferred “te confirmo”), `concierge-transaction.ts` (prior), engine provenance `serviceFactSource`  
UI: none  
TEST: `scripts/god-level-hardening.ts`, `scripts/god-level-holdout.ts`, wired in `test-natural-conversation-engine.mjs`  
DOC: this file, mutation map, evidence manifest

No billing/inventory/CRM creep.

## 9–11. OPENAI / BACKEND / TOOLS

Unchanged contract: OpenAI interprets language after authorized writes when a key exists. Backend owns CREATE/CANCEL/calendar. Tools reuse `CONCIERGE_TOOLS`. Hallucinated tool name → `{ ok: false, reason: "unknown_tool" }` (no mutation).

## 12–18. POLICIES

CREATE only ACTIONABLE|EXPLICIT through the gate. Conversation may exist with 0 HS (greetings proven). Promotion is `ensureActiveServiceRequest` after the gate, not a new table. Partial multi-intent: cancel interceptor can complete cancel then remainder CREATE; if CREATE fails, cancel remains and reply must not claim both succeeded (grounded cancel reply + later ensure null).

## 19–23. VALIDATION / ISOLATION / IDEMPOTENCY

Validators block unsupported commitments and `para por`. Isolation suites remain in `npm test`. Browser two-tab UX not re-run live.

## 24–27. 50+ TURN / BLIND / BROWSER / MOBILE

Engine 50+ turn: prior campaign + final-eval **PASS** (empty key).  
Blind script: **PASS**.  
Holdout A/B/C isolated: **PASS** (B had 1 FN `mandame un tecnico`; operator generalized; B re-run green — not a frozen three-clean-pass under §206).  
Browser 30 / mobile: **FAIL** (not executed).

## 28. ANTI-CHEATING

No HS-114/117 in production intent/gate. Holdout/hardening prompts are test-only.

## 29–31. REGRESSION / npm test / build

See engineering summary after this run.

## 32–33. METRICS / SCORES

Isolated premature HS / packed reask / wrong cancel: 0 on suites run.  
Naturalness live gpt-4o: **unscored**. Required ≥9 → FAIL for CERTIFIED.

## 34–35. P0 / P1

**P0: 3** — live Browser 30; live naturalness; OpenAI still not pre-INSERT interpreter (`completeTurn` after authorized INSERT).  
**P1: 4** — mobile evidence; failure-injection campaign this session; holdout B required one operator fix (tainted “three clean passes”); SWITCH abandon no longer cancels without cancel speech-act (behavior change, documented safer).

## 36. REMAINING RISKS

Typos beyond operators. OpenAI formatter gap. Contact-form HS path is outside this firewall.

## 37. VERDICT

**NOT CERTIFIED**  
DEPLOYED: **NO**

## HARD-GATE DASHBOARD

| Gate | Result |
| --- | --- |
| SEMANTIC UNDERSTANDING | PASS (isolated) |
| REQUEST CREATION BOUNDARY | PASS (isolated) |
| MULTI-FACT EXTRACTION | PASS |
| KNOWN-FACT REASK | PASS |
| REFERENCE RESOLUTION | PASS (isolated cancel-ref) |
| NEGATION/PRESERVATION | PASS (isolated 40) |
| MULTI-INTENT | PASS (isolated) |
| CANCELLATION | PASS (isolated) |
| RESCHEDULING | PASS (prior suites) |
| CALENDAR GROUNDING | PASS (policy) |
| TOOL GROUNDING | PASS |
| RESPONSE GROUNDING | PASS (validator) |
| CUSTOMER ISOLATION | PASS (engine) |
| TENANT ISOLATION | PASS (`npm test` ops) |
| IDEMPOTENCY | PASS (lifecycle) |
| CONCURRENCY | FAIL (live two-tab UX not run) |
| LONG CONVERSATION | PASS (engine) |
| HOLDOUT A | PASS |
| HOLDOUT B | PASS (after 1 operator fix) |
| HOLDOUT C | PASS |
| BROWSER HUMAN TEST | FAIL |
| MOBILE | FAIL |
| OPERATIONS REGRESSION | (npm test) |
| AUTONOMOUS REGRESSION | (npm test) |
| npm test | PASS |
| npm run build | PASS |

P0: 3  
P1: 4
