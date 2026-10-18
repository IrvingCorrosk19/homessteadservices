# HS-2026-000077 — RCA coherencia reserva vs tarjeta

**Base SHA investigación:** `b47f034` (location PASS; no reabrir)
**Cita histórica:** `HA-5d3e3e5e` · `2026-10-19 16:00` (luego CANCELLED al cerrar el test de ubicación)

## Hallazgos en DB (post-cancel del journey de ubicación)

| Campo | Valor |
|-------|--------|
| `revenue_appointments` | `HA-5d3e3e5e` existió CONFIRMED → card `scheduled`/`when` correctos vía `getActiveAppointmentIdForLead` |
| `state.appointmentId` | `""` (vacío) |
| `state.awaitingSlotSelection` | `true` |
| Inyecciones | Ninguna activa (`.concierge-test-inject` ausente; `CONCIERGE_TEST_INJECT` vacío) |

## Causa raíz

1. **La reserva sí se persistió** en `revenue_appointments`. La tarjeta no mentía.
2. **Recovery / reply no leían la cita viva del lead** — solo `state.appointmentId` + tools del turno. Con `appointmentId` vacío, la respuesta genérica (“No pude completar este mensaje…”) **omitió fecha/hora** aunque el card ya mostraba `scheduled`.
3. Turnos siguientes (“ok, confirmo la zona”, corrección a El Cangrejo) el modelo **reintentó `book_appointment`**. Con oferta consumida / estado desfasado → `no_client_selection` / copy de “falló la reserva”, **sin tocar la cita real**.
4. Corregir dirección actualizó geo/unit (PASS ubicación) pero el LLM mezcló eso con re-reserva.

## Por qué el PASS de recovery anterior no cubrió esto

`verify-recovery-via-endpoint` PASS exigía `book` en `toolsExecuted` **y** `state.appointmentId` poblado en el mismo turno del inject. HS077 falló el camino **cita en DB/lead + state desincronizado + turns posteriores sin book ok en trace** — fuera de ese happy path.

## Fallo posterior a persistir identificado

En la prueba dirigida posterior se observó `ConciergePostPersistReplyFailed` con `stage=fetch failed` **después** de persistir la cita: la operación se conservó; el fallo de reply se registró en `facts.lastPostPersistReplyError` y la respuesta se reconcilió con el when de DB.
