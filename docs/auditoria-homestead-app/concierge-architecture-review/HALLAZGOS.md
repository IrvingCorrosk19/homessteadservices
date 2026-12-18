# HALLAZGOS — Concierge architecture review

## 1. Hechos comprobados

1. Producción corre `AI_CONCIERGE_ENGINE=n8n`, `AI_CONCIERGE_N8N_MODE=remote`, `AI_CONCIERGE_DRY_RUN=false`.
2. Workflow activo: `CAxj8CqpOL01WC9L` — *HOMESTEAD — Concierge Turn Coordinator (prod v2)*, webhook `homestead-concierge-turn`, n8n `2.3.6`.
3. n8n **orquesta** HTTP a `/api/internal/concierge/*`; la lógica de negocio vive en el backend (`business-tools`).
4. En el path n8n de interpret/route/compose, el código marca **`modelCalled: false` / `usedModel: false`** — respuestas de plantilla/regex.
5. Contenedor web recreado `2026-10-17T07:48:10Z`; Git SHA de imagen **no** expuesto en env.
6. Caso **HS-2026-000141** existe (NEW, plumbing); conversación `f3c7f89e-…`; 8 turns `DONE` con `nextAction` en `reply_json`.
7. Primer `hola` (06:57Z) → `ASK_MISSING` + plantilla de teléfono; segundo `hola` (20:44Z) → `GREET`.
8. Tras need de lavamanos → pide teléfono; tras teléfono → zona; tras zona → `UPSERT_AND_CONTINUE` y folio.
9. Outbox `service_request.created` y `control.push.new_request` quedaron **DELIVERED** (~1s). Sin citas.
10. Mensajes `manana` / `… manana a las 3 …` → `nextAction=ASK_MISSING`, sin slots, sin `CHECK_AVAILABILITY`.
11. Working tree local sucio sobre `da16411`; no equivale 1:1 al binario desplegado.
12. Auth backend↔n8n por header secret compartido; tools fallan en JSON `ok:false` con HTTP 200.

---

## 2. Defectos demostrados (con evidencia de caso o código+caso)

| ID | Defecto | Evidencia |
|----|---------|-----------|
| D1 | Saludo inicial pedía teléfono (form-first) en turno pre-redeploy | Turn 0 `nextAction=ASK_MISSING`, reply teléfono |
| D2 | Pregunta del usuario sobre “obarrio” no recibe respuesta sustantiva; se re-pide zona | Turn 4 reply = plantilla zona |
| D3 | Intención de agenda con “manana”/hora tipográficamente ruidosa no entra a disponibilidad | Turns 6–7 `ASK_MISSING`; regex `wantsSlots` exige `mañana` con tilde |
| D4 | Bucle de la misma pregunta de día/franja sin ofrecer slots ni parsear preferencia | Turns 6–7 replies idénticas; `when:""` |

**Nota:** D1 puede estar **parcialmente mitigado** en la imagen post-07:48 (Turn 1 GREET). D2–D4 siguen reproducidos **después** del redeploy en el mismo caso.

---

## 3. Hipótesis

1. La imagen de las 07:48Z corresponde al commit de phone-loop (`da16411` o vecino) — **no cerrado** sin etiqueta de build.
2. “obarrio” no matchea `operations-qa` → `handled=false` (código lo hace plausible; no hay log `branch=ops_*` en turn).
3. Typos (“oarece”, “atre”) impiden parseo de hora aunque se normalice “manana”.
4. `service_requests.conversation_id = null` es deuda de wiring, no de lógica de chat (el vínculo está en state).
5. Texto GREET prod (“asesor”) vs repo local (“asesor virtual”) indica **drift menor** compose/WF Code vs working tree.

---

## 4. Información faltante

- Git SHA / digest exacto de la imagen `homestead_web` en runtime.
- Execution JSON nodo-a-nodo de n8n `9979–9987` / `9782`.
- Filas `concierge_usage` por conversation (¿algún token OpenAI colateral?).
- Confirmación de recepción física en APK (solo DELIVERED FCM).
- Diff byte-a-byte WF prod vs `n8n/homestead-n8n-concierge-turn.prod.json` (export sanitizado disponible; comparación exhaustiva de cada Code node pendiente de herramienta).
- Estado `state_json` versionado por turno (solo estado final + turns).

---

## 5. Recomendaciones priorizadas (NO implementadas)

| Prio | Recomendación | Por qué |
|------|---------------|---------|
| P0 | Normalizar acentos/typos en `wantsSlots` y parseo de “mañana/manana + hora” → `CHECK_AVAILABILITY` o save preferredDate/Time | Desbloquea agenda (D3/D4) |
| P0 | Si el usuario pregunta meta/ops mientras falta zona, contestar la pregunta (`ops_then_location`) con match fuzzy / fold | D2 |
| P1 | Etiquetar builds con `GIT_SHA` en imagen/env | Cierra diagnóstico prod↔repo |
| P1 | Persistir `branch` de compose y `modelCalled` en `reply_json` / intelligence | Auditoría sin inferencia |
| P1 | Enlazar `service_requests.conversation_id` al crear HS | Forense más simple |
| P2 | Diff automático WF prod vs JSON repo en CI | Evita drift de Code nodes |
| P2 | Distinguir métricas “engine=n8n” vs “LLM invoked” en observabilidad | Evita falsa sensación de IA |
| P3 | Documentar que GREET/ASK son plantillas en runbooks de soporte | Expectativa de negocio |

---

## 6. Lectura ejecutiva

El Concierge productivo **no es un agente LLM autónomo en cada turno**: es un **coordinador n8n + reglas TypeScript + plantillas**, con OpenAI disponible sobre todo en el motor legacy/visión. HS-2026-000141 muestra que el pipeline **sí crea folio y push**, pero **falla la comprensión conversacional de agenda y de meta-preguntas**, y que un saludo temprano (pre-imagen) aún exhibió el antipatrón teléfono-primero.
