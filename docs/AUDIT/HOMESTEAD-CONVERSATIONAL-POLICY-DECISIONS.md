# Homestead conversational policy decisions

DATE: 2026-09-01 America/Panama  
STATUS: engineering register (not a product redesign)  
DEPLOYED: NO

This file records **policy**, not keyword tables.

## When an HS is created

CREATE only when the current turn has **actionable Homestead service intent** (`ACTIONABLE` or `EXPLICIT`) **and** `authorizeConversationAction("CREATE_REQUEST")` allows it.

Not sufficient: service classification, problem mention, diagnostic question, catalog/capability/price, greeting, hypothetical, quoted third-party command, blank input.

## Conversation without HS

A conversation may exist with zero service requests. Conversational facts are not operational work.

## One vs multiple HS

One message listing several problem nouns does **not** create one HS per noun.

A second HS requires an explicit new-job operator (or a later turn with independent actionable intent). Safer conflict: CANCEL + CREATE without that operator denies CREATE.

Two symptoms of the same trade (e.g. AC not cooling and noisy) stay one need unless the customer clearly separates jobs.

## Vague vs actionable

Vague/diagnostic: converse, HS delta = 0.

Clear visit/repair request (“necesito que vengan”, “mándame un técnico”) even without name/date/phone: HS may be created; missing details collected afterward.

## Appointment vs request cancellation

“cancela la cita” → appointment-only; HS remains.

“cancela la solicitud” → HS cancellation (and linked future HA per existing cancel pipeline).

## Repeat / revisit

“volvió la fuga” is not automatic new HS. Follow current-turn actionability + existing request continuation. Do not invent a second job from history.

## Optional vs required data

Optional refusal (“no” to extra reference) continues the flow. Required data is playbook-scoped (e.g. lock photos stay on lock, not plumbing).

## Ambiguity

Low-consequence classification may proceed. High-consequence target (which of two HS to cancel) must clarify. Two equally plausible consequential targets: ask once.

## Confirmation

Do not add universal “¿estás seguro?” to hide weak semantics. Preserve existing product confirmation only where already required.

## Booking

A date mention is not a booking. “mañana te confirmo” is deferred reply, not a slot. Last-moment “agenda… mejor no” withdraws booking. Quoted “tú dijiste cita confirmada” is not a new book command.

## Hypothetical / quoted speech

“si yo quisiera cancelar, ¿cómo sería?” and attributed quotes of someone else’s cancel text do **not** mutate.

## Conversation reset

Reset clears conversational context. It does **not** cancel persisted HS unless an authorized cancel speech-act exists (`cancelExistingHs: false` on reset).

## OpenAI vs backend (safer architecture)

Chosen safer order:

raw text → `resolveTurnIntent` → `buildTurnActionPlan` → `authorizeConversationAction` → authorized tool/`ensureActiveServiceRequest` → DB/calendar observation → OpenAI language (if key) → grounded reply.

OpenAI is **not** a pre-INSERT mutation authority. Backend policy is the hard gate.

## Fail-closed CREATE

`ensureActiveServiceRequest` will **not** INSERT a new HS unless the caller passes an explicit `authorization` that is allowed. Missing authorization is deny, not “recompute from raw text”.

## CREATE_APPOINTMENT

`create_appointment` (tool and deterministic book) must pass `authorizeConversationAction("CREATE_APPOINTMENT")`.
