# Invariant matrix (INV-01 … INV-30)

Code enforcement is backend/policy, not prompt-only.

| ID | Invariant | Enforced by | Test |
| --- | --- | --- | --- |
| INV-01 | Informational cannot CREATE HS | `authorizeConversationAction("CREATE_REQUEST")` + `classifyActionableServiceIntent` | `zero-defect-invariants.ts`, holdout A/B/C |
| INV-02 | Classification ≠ CREATE | actionability POSSIBLE vs ACTIONABLE | invariants INV-02; HUMAN-C |
| INV-03 | Actionable creates at most one HS | `ensureActiveServiceRequest` reuse `activeLeadId` | INV-22 retry |
| INV-04 | HS reference ≠ CREATE | `classifyExistingRequestOperation` blocks create | INV-04 |
| INV-05 | Cancel ≠ CREATE | cancel speech-act + gate deny CREATE | INV-05, holdout F |
| INV-06 | Reschedule ≠ CREATE | RESCHEDULE primary action | INV-06 |
| INV-07 | List/count read-only | CHECK_STATUS / READ_REQUESTS | INV-07; hardening READ |
| INV-08 | Known facts not re-asked | packed extraction + validator | HUMAN-D |
| INV-09 | Calendar claims need evidence | response validator + calendar tools | prior calendar suites |
| INV-10 | Booking claim needs HA | `create_appointment` + validator | CREATE_APPOINTMENT auth |
| INV-11 | Cancel claim needs persist | grounded cancel reply | cancellation engine tests |
| INV-12 | Create claim needs persist | folio only after ensure success | lifecycle announce |
| INV-13 | Preserve constraint | gate deny CREATE/SWITCH | holdout F |
| INV-14 | Historical service ≠ auto-active | transition + provenance | service-transition auth |
| INV-15 | Current correction wins | `speechAfterSelfCorrection` | parseClock / name |
| INV-16 | Pending Q is not extraction filter | `applyPackedExtraction` | intent-pack |
| INV-17 | Conversation with 0 HS | greetings / empty / catalog | hardening GREET |
| INV-18 | Customer isolation | requestOwnedByConversation | npm test isolation |
| INV-19 | Tenant isolation | ops DB scoping | npm test ops |
| INV-20 | Failed/hypothetical semantics ≠ mutate | speech-act-safety + fail-closed ensure | hypothetical/quoted/blank |
| INV-21 | Failed tool ≠ success claim | validator + tool `ok: false` | validator |
| INV-22 | Retry ≠ duplicate HS | ensure existing id | INV-22 |
| INV-23 | Stale async ≠ overwrite | tryBeginTurn busy | HOLDOUT J |
| INV-24 | Appointment-only keeps HS | CANCEL_APPOINTMENT_ONLY | cancellation engine |
| INV-25 | Reset ≠ cancel HS | `cancelExistingHs: false` | INV-25 |
| INV-26 | Declined optional ≠ loop | anti-reask | prior next-action tests |
| INV-27 | Current image for current service | photo-link / playbook | image suites |
| INV-28 | Switch clears incompatible reqs | `clearServiceScopedState` | transition |
| INV-29 | DB fact ≠ new intent | `serviceFactSource` | INV-29 |
| INV-30 | One turn, one outcome | single `conciergeTurn` composition | engine |

Prompt-only safety: **none** of INV-01, 05, 10, 11, 12, 18, 20, 22 are prompt-only.
