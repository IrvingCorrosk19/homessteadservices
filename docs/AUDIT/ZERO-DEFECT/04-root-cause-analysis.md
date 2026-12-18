# Root-cause graph — known human failures

STATUS of HS-114 / HS-116 / HS-117 / packed re-ask: **ELIMINATED** in isolated engine/DB tests. Not a live Browser re-proof.

## HS-114 — catalog question created a request

| Step | Evidence |
| --- | --- |
| OBSERVED | “Hola quiero uns ervicios que me ofreces?” → HS-2026-000114 |
| ROOT CAUSE | `hasValidServiceIntent` treated catalog/typo `servicio` as CREATE; `ensureActiveServiceRequest` INSERT before speech-act authorization |
| LAYER | BUSINESS POLICY / ORCHESTRATION |
| FIX | `classifyActionableServiceIntent` catalog/capability ≠ CREATE; `resolveTurnIntent` → `authorizeConversationAction("CREATE_REQUEST")` before INSERT; `ensureActiveServiceRequest` **requires** caller `authorization` (fail closed) |
| INVARIANT | INV-01, INV-02, INV-17 |
| REGRESSION | `scripts/god-level-hardening.ts` HUMAN-A; greetings; informational Δ=0 |
| HOLDOUT | A/B/C informational rows |
| STATUS | ELIMINATED (isolated) |

## HS-116 — cancel/preserve created another AC request

| Step | Evidence |
| --- | --- |
| OBSERVED | cancel HS-114, keep the other → HS-2026-000116 AC |
| ROOT CAUSE | lexical `ac` matched inside `activa`; DB service treated as new user intent; INSERT |
| LAYER | REFERENCE / SEMANTIC / POLICY |
| FIX | word-boundary aliases; `serviceFactSource` BUSINESS_DB ≠ CURRENT_USER_EXPLICIT; preserve/do-not-create blocks CREATE; cancel interceptor authorized |
| INVARIANT | INV-05, INV-13, INV-29 |
| REGRESSION | cancel-ref paraphrases; negation suite; INV-05 |
| HOLDOUT | F |
| STATUS | ELIMINATED (isolated) |

## HS-117 — vague sink statement created plumbing HS

| Step | Evidence |
| --- | --- |
| OBSERVED | “seme danio algo debajo del fregador” → HS-2026-000117 |
| ROOT CAUSE | PROBLEM_MENTION ≡ CREATE |
| LAYER | SEMANTIC / POLICY |
| FIX | actionability POSSIBLE ≠ CREATE; INSERT only ACTIONABLE\|EXPLICIT through the gate |
| INVARIANT | INV-02 |
| REGRESSION | HUMAN-C; diagnostic transition |
| HOLDOUT | A/B/C problem-mention rows |
| STATUS | ELIMINATED (isolated) |

## Packed date/time lost while another field pending

| Step | Evidence |
| --- | --- |
| OBSERVED | name+phone+mañana 10 → asked day/time again |
| ROOT CAUSE | pending field filtered extraction / fallback ignored parsed when |
| LAYER | STATE / EXTRACTION |
| FIX | `applyPackedExtraction` inspects whole message; pending question is not a filter; deferred “te confirmo” is not a slot |
| INVARIANT | INV-08, INV-16 |
| REGRESSION | HUMAN-D packed; intent-pack |
| HOLDOUT | G sample |
| STATUS | ELIMINATED (isolated) |

## Hidden second CREATE path (handoff)

| Step | Evidence |
| --- | --- |
| OBSERVED | `canHandoffLead(phone+problem)` → `createLeadFromConcierge` without speech-act |
| FIX | CREATE gate on handoff/tools; painting SWITCH must pass `CREATE_REQUEST` auth; ensure INSERT fail-closed without authorization |
| INVARIANT | INV-20 |
| STATUS | ELIMINATED (isolated) |
