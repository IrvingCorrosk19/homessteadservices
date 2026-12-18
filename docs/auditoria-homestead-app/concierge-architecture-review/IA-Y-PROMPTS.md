# IA Y PROMPTS — Inteligencia real vs plantillas

## Veredicto

En **producción actual** (`ENGINE=n8n`, `N8N_MODE=remote`), el turno típico del caso HS-2026-000141 **no llama al modelo OpenAI**. n8n coordina tools determinísticas en el backend; las respuestas salen de plantillas / `composeConversationalAsk` / nodos Code.

`engine=n8n` ≠ “la IA participó”.

---

## 1. Proveedor, modelo y parámetros efectivos

| Ítem | Valor | Cuándo aplica |
|------|--------|----------------|
| Proveedor | OpenAI (API key SET en web) | Path **legacy** `conciergeTurn`, y cualquier tool/visión que invoque completion |
| Modelo efectivo (env) | `OPENAI_TEXT_MODEL=gpt-4o`; `OPENAI_CONCIERGE_MODEL` vacío → `conciergeModel()` = `gpt-4o` | Flags |
| Temperatura (legacy) | `0.5` en completion de tools (`concierge-engine.ts`) | Solo legacy |
| Tools legacy | `CONCIERGE_TOOLS` + loop ≤3 rounds | Solo legacy |
| Path n8n tools | `modelCalled: false` en `toolInterpret`, `toolRouteDecision`, `toolComposeAsk` | Prod actual |

**Comprobado en turns 141:** `reply_json` incluye `nextAction` y texto de plantilla; no hay campos de usage/tokens en esas respuestas. Tabla `concierge_usage` **no fue consultada turno-a-turno** en este paquete (información faltante para afirmar “0 tokens” absolutos).

---

## 2. Dónde se llama al modelo

| Ubicación | Rol |
|-----------|-----|
| `src/lib/concierge-engine.ts` → `completeTurn` / chat.completions | Motor **legacy** con system prompt + tools |
| `src/lib/concierge/digital-lock-vision.ts` | Visión (temperature 0) — casos cerradura digital / foto |
| Path n8n `business-tools` interpret/route/compose | **No** llama OpenAI (código actual) |

---

## 3. Instrucciones que recibe el modelo (legacy — sanitizadas)

Solo cuando `AI_CONCIERGE_ENGINE=legacy` (o conversaciones ya pineadas a legacy).

Construcción aproximada (`conciergeTurn`):

1. **System:** `conciergeSystemPrompt(knowledge, playbookBlock + questionEconomy + digitalLock?)`  
   - Knowledge version: `hs-concierge-v3.3-n8n`  
   - Incluye catálogo de servicios Homestead, reglas de no inventar horarios/folios, economía de preguntas.
2. **System opcional:** bloques INTERRUPCIÓN / CALENDAR_RESULT / GROUNDED_COMPANY_OR_MEMORY_TRUTH.
3. **System:** `ESTADO ACTUAL: { name, phone:valid|…, location, service, problem, preferredDate/Time, lead, appointmentId, offeredSlots[0..4], photos, nextAction, … }` + hints de readiness/planner.
4. **Historial:** últimos ~10 mensajes, `redactForModel` (teléfonos/PII).
5. **Tools:** registro `CONCIERGE_TOOLS` (create/update/check/book/cancel/etc. — ver `concierge-tools.ts`).

Texto completo del system prompt: ver archivo empaquetado `codigo/src/lib/concierge-knowledge.ts` + función `conciergeSystemPrompt` en dependencias del engine. **No se reproduce aquí un volcado gigante**; el revisor externo debe abrir esos archivos.

**Path n8n:** no hay system prompt al modelo en el turno; hay plantillas en español en `compose-conversational-ask.ts` y replies en nodos Code del WF.

---

## 4. Historial, hechos y conocimiento comercial (n8n path)

Por turno remoto:

1. `toolInterpret` → `applyPackedExtraction` + `detectServices` + `classifyActionableServiceIntent` → persiste `state_json`.
2. `toolRouteDecision` → `nextAction` + `missing` + `context` (`buildStructuredContext`).
3. `compose_ask` → plantilla según `kind` + `chooseNextQuestion` (puede llamar `answerOperationsQuestion` para FAQ ops).
4. Conocimiento comercial ops: `operations-qa.ts` (reglas léxicas, no LLM).
5. Playbooks: `service-playbooks.ts`.

No se envía transcript completo a OpenAI en este path.

---

## 5. Herramientas (contratos internos)

Endpoint: `POST /api/internal/concierge/:action`  
Auth: `x-homestead-internal-secret`  
Allowlist (`[action]/route.ts`):

`get_context`, `interpret`, `save_facts`, `upsert_request`, `check_availability`, `book_appointment`, `reschedule`, `cancel`, `business_contact`, `human_handoff`, `list_services`, `reconcile_request`, `route_decision`, `second_service`, `cancel_all_ask`, `cancel_all_confirm`, `finalize_turn`, `compose_ask`.

Envelope típico: `{ ok, tool, data?, code?, message?, modelCalled? }`.  
Errores de negocio: HTTP **200** + `ok:false` (para que n8n no aborte).

---

## 6. Quién decide la siguiente pregunta / acción

| Decisión | Actor |
|----------|--------|
| `nextAction` (GREET, ASK_MISSING, UPSERT_AND_CONTINUE, CHECK_AVAILABILITY, BOOK, …) | `toolRouteDecision` en backend (regex + state) |
| Switch de ramas | Nodo n8n `Switch nextAction` |
| Texto de pregunta | `composeConversationalAsk` / nodos Reply Code |
| Agenda real | tools `check_availability` / `book_appointment` / `reschedule` |
| Legacy | planner + modelo + tool calls |

---

## 7. Respuestas plantilla (ejemplos comprobados)

| Situación | Fuente | Ejemplo |
|-----------|--------|---------|
| GREET | compose / Reply greet | “Hola, soy el asesor… ¿En qué servicio…?” |
| Pedido de teléfono | compose branch phone | “¿me compartes un teléfono?…” |
| Pedido de zona | compose | “¿En qué zona o barrio estás?…” |
| Folio | compose folio_continue / lifecycle | “Quedó registrada HS-… de plomería…” |
| Fallback n8n down | `formFallbackReply` | “No pude completar este mensaje con el coordinador…” |
| Confirm cancel | templates en coordinator/tools | “¿Confirmas que cancelo…?” |

---

## 8. Guards que reemplazan / alteran salida del modelo

**Legacy:** `applyNaturalStyleGuard`, `natural-response-validator`, speech-act safety, tool-loop guard, redaction, interruption blocks.

**n8n path:** `applyNaturalStyleGuard` sobre compose; no hay “modelo a reemplazar” si `usedModel:false`. Ops FAQ solo si `answerOperationsQuestion.handled`.

---

## 9. Rutas que omiten la llamada a IA por completo

Comprobado por código:

- Todo el flujo n8n remoto para interpret / route / compose / upsert / book / cancel (salvo que una tool interna invoque visión/LLM — digital lock vision es el caso especial).
- Respuestas GREET / ASK_MISSING / fallbacks.
- Eventos `CHAT_STARTED` / rate-limit / disabled.

Legacy con early-returns también puede evitar completion (p.ej. busy queue) — ver engine.

---

## 10. Prompt version vs realidad conversacional

`CONCIERGE_PROMPT_VERSION` sigue etiquetando v3.3-n8n aunque el path productivo **no use** ese prompt en cada turno. Es un marcador de build/conocimiento, no prueba de invocación LLM.
