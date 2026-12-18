# Matriz — Widget real + n8n local MODE=remote + modelo real

**Conv:** `845f7631-6463-41c8-965c-565b4f66f4c6`  
**Base:** `0191c65` → commit de cierre en `feat/concierge-real-agent`  
**Entorno:** Next `:3095`, n8n lab remoto, sim push `:8791`, SQLite `data/agent-dev`  
**Leyenda:** PASS | PARCIAL | FAIL | NO PROBADO

## Recorrido funcional (navegador)

| # | Paso | Resultado | Evidencia DB/UI |
|---|------|-----------|-----------------|
| 1 | Saludo → descripción problema (lavamanos) | **PASS** | Turno inicial; CAPTURAS/01 |
| 2 | Pregunta intermedia (Costa del Este / apto / desde ayer) sin re-pedir datos basales al avanzar | **PASS** | CAPTURAS/02; turns mid-context |
| 3 | Captura nombre/tel/ubicación + corrección Pérez→Ramírez | **PASS** | HS name `Carlos Ramirez`, phone `+50766778833` |
| 4 | Crear HS; folio solo tras persistir | **PASS** | `HS-2026-000013` plumbing NEW; CAPTURAS/03 |
| 5 | “mañana a las 3 de la atre” → interpreta, consulta, ofrece alternativas | **PASS** | 15:00 no; ofreció 08/10/12/14; CAPTURAS/04 |
| 6 | Seleccionar horario disponible y reservar | **PASS** | Tras fix 12h auth: `14:00` CONFIRMADA (HA-4507c3ec v2); CAPTURAS/05 |
| 7 | Reload navegador: conserva contexto/solicitud/cita | **PASS** | CAPTURAS/06; misma conv + HS + cita |
| 8 | Reprogramar; libera anterior; no duplica cita | **PASS** | Una sola cita `10:00` RESCHEDULED v3/v4; 14:00 liberado; CAPTURAS/08 |
| 9 | Cancelar → “sí, pero no canceles” debe conservarse | **PARCIAL→FIX** | DB mantuvo cita (PASS). UI dijo “cancelada” en ese turno (FAIL texto). Código: `clientDeniesCancellation` + rewrite en `agent-turn`. No se re-ejecutó el turno histórico. |
| 10 | Cancelación inequívoca; estado + slot libre | **PASS** | `HA-4507c3ec` CANCELLED; `activeOn10=[]`; CAPTURAS/09 |
| 11 | Recordatorio anterior invalidado / no despacha | **PASS** | 3 reminders CANCELLED; `verify-cancelled-reminder-nodispatch.mjs` pass (checked=0, outbox remind=0) |
| 12 | Otro servicio; conserva primera; maneja segunda | **PASS** (tras fix) | `HS-2026-000013` plumbing intacta; `HS-2026-000015` electrical NEW. `000014` fue creación incorrecta (plumbing) cancelada en repair. UI card de 015 aún etiqueta “Plomería” (cosmético; DB electrical). CAPTURAS/10 |

## Notificaciones (simulado — separado de FCM físico)

| Caso | Resultado | Evidencia |
|------|-----------|-----------|
| new_request HS-000013 → destinatario op:2 | **PASS** | outbox DELIVERED; sim `idempotency=...:HS-2026-000013:op:2` |
| Idempotencia / reintento sin duplicar evento outbox | **PASS** | 1 event_id; sim recibió 2 HTTP (503→retry) misma key |
| new_request HS-000015 | **PASS** | outbox DELIVERED attempts=0; sim 1 receive |
| Reminders tras reserva/reprogramación (schedule en DB) | **PASS** | revisiones PENDING→CANCELLED al reprogramar/cancelar |
| Reminder due no despacha si CANCELLED | **PASS** | verify script |
| Entrega reminder al sim en fire real | **NO PROBADO** | fire_at futuro; invalidación probada en su lugar |
| FCM real / recepción física dispositivo | **NO PROBADO** | explícito |

## Correlación

Ver `CORRELACION/conversation-hs-appt-outbox.json` y `TRANSCRIPCIONES/browser-full.json`.

## Pendientes explícitos

1. FCM real + recepción física (A06 hardware).
2. Re-certificar turno “sí, pero no canceles” en UI limpia (código ya corrige respuesta).
3. Label UI requestCard/serviceContext para 2º HS (DB ok; chip UI dice Plomería).
4. Deploy VPS: **NO HECHO** (no autorizado en este cierre).
