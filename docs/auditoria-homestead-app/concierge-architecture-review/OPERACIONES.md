# OPERACIONES DE NEGOCIO — Crear, consultar, agendar, reprogramar, cancelar

Fuente principal: `src/lib/concierge/business-tools.ts` + `service-requests.ts` + `control-push.ts` + WF n8n.

Auth interna: header `x-homestead-internal-secret` en `/api/internal/concierge/*`.  
Auth cliente chat: same-origin + cookie; **no** JWT de usuario final.

---

## Matriz

| Operación | Función / endpoint | Requisitos | Confirmación | DB | Eventos | Respuesta al agente (n8n) |
|-----------|-------------------|------------|--------------|----|---------|---------------------------|
| Crear / upsert HS | `toolUpsertRequest` → `upsert_request` | Teléfono VALID + zona + servicio/problema (salvo dry-run); `AI_CONCIERGE_CREATE_LEADS` | No (creación directa) | INSERT/UPDATE `service_requests`; `activeLeadId` | `service_request.created` + `control.push.new_request` si nuevo | `{ ok, publicId, announce, … }` |
| Consultar contexto | `get_context` / `interpret` | conversationId | — | read state | — | snapshot sin teléfono raw |
| Disponibilidad | `check_availability` | contact VALID; date/service opcionales | — | lee agenda revenue; escribe `offeredSlots` | — | slots[] |
| Agendar | `book_appointment` | slot date/time; lead; idempotencyKey | implícita al elegir slot | appointment row; state.appointmentId | outbox/push según implementación book | ok + label o error |
| Reprogramar | `reschedule` | cita activa + nuevo slot o availability | flujo RESCHEDULE en switch | update appointment | eventos reschedule si existen | reply |
| Cancelar cita | `cancel` scope=appointment | pending confirm o `customerConfirmed` | **sí** (pendingConfirmation) | cancela cita, HS puede quedar open | outbox cancel | reply |
| Cancelar solicitud | `cancel` scope=request | idem | **sí** | status cancelado | outbox | reply |
| Cancelar todas | `cancel_all_*` | pending CANCEL_ALL | **sí** | multi | — | reply |
| Contacto comercial | `business_contact` | config verificada | — | — | — | texto fijo |
| Handoff humano | `human_handoff` | — | — | flag state | — | reply |
| Compose pregunta | `compose_ask` | state | — | patch facts ask counters | — | reply plantilla |

Errores inciertos: tools `ok:false` + `code`; n8n sigue a ramas compose/fail; no se inventa folio.

---

## Crear HS — detalle

1. `route_decision` → `UPSERT_AND_CONTINUE` cuando hay need + datos, o lead ya activo.
2. Nodo `Tool upsert_request` / `Tool upsert before availability`.
3. Backend crea `public_id` estilo `HS-YYYY-######`.
4. Si **no** dry-run:  
   - `enqueueOutbox(… eventType: service_request.created …)`  
   - `enqueueNewRequestPush(publicId, { isTest })` → fila `control_push_outbox` `control.push.new_request`.
5. Compose folio: “Quedó registrada HS-…”.

**Caso 141 (comprobado):**

- Creado `2026-10-17T20:45:25.478Z`, status `NEW`, service `plumbing`.
- `automation_outbox` `service_request.created` → `DELIVERED` ~1s después.
- `control_push_outbox` `control.push.new_request` → `DELIVERED` ~1s después.
- `appts`: vacío (no se agendó).

---

## Cuándo se genera el push vs recepción física

| Etapa | Significado |
|-------|-------------|
| Enqueue outbox | Evento persistido (idempotent key) |
| status `DELIVERED` | Worker aceptó envío a FCM / proveedor (**aceptación de API FCM**, no prueba de UI) |
| App Control abre / muestra | Requiere token device válido, app instalada, permisos, y que el usuario mire la notificación — **no evidenciado** en este diagnóstico |

**No se reenviaron** notificaciones durante la auditoría.

---

## Agendar / “mañana a las 3”

Rama `CHECK_AVAILABILITY` en `toolRouteDecision` exige:

```ts
wantsSlots = /\b(horario|disponib|cita|agendar|mañana|pasado\s+mañana)/i.test(text)
&& contactStatus === VALID
```

**Comprobado:** textos `manana` / `te oarece manana a las 3 de la atre` **no** contienen `mañana` con tilde ni las otras palabras → `nextAction=ASK_MISSING` → se repite pregunta de día/franja **sin** llamar `check_availability`.

Hipótesis reforzada por código: falta normalización acentos / “a las 3”.

---

## Autorización

- Cliente web: no puede llamar tools internas.
- n8n: solo con secret compartido.
- Admin/Control: rutas `/api/admin/*` y sesión Control aparte (fuera del widget).
- Dry-run: bloquea side-effects reales de leads.

---

## Cancelación — trampas conocidas (código)

- Verbos ES (`cancelar|cancela|…`); token inglés/nombre `Cancel` se evita a propósito.
- Afirmación `sí` con Unicode; requiere `pendingConfirmation`.
- Sin confirmación → solo ASK, no mutación.

---

## Respuesta al “agente”

En este diseño el “agente” es el **workflow n8n** + tools backend, no un Agent node de LLM. Cada tool devuelve JSON consumido por nodos Code/IF/Switch.
