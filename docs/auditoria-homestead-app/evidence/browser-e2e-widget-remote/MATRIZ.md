# Matriz ? Widget remote E2E (cierre puntos race-closed review)

**SHA funcional a certificar:** `b91b1d2` (`b91b1d2a45a1c0f4277760c79c1ea56892e449d3`); tip documental `0b107c8`
**Conv limpia previa (Ana Vargas):** `5cabd97b-?` (historial; cancel repetia confirmacion ? corregido)  
**Entorno:** Next `:3095`, n8n `MODE=remote` v4, sim `:8791`, `DATA_DIR=data/agent-dev`  
**Leyenda:** PASS | FAIL | BLOCKED | NO PROBADO

## Capas de evidencia (separadas)

| Capa | Que demuestra | Archivos |
|------|---------------|----------|
| Navegador / chat API widget | Cancel A/B + card | `verify-browser-cancel-scopes.json` |
| API (fetch, no UI) | Book + card.when | `verify-api-slot-path.json` / `smoke-api-slot-path.mjs` |
| DB / tools dirigidos | Cancel once, recovery, dual-process | `verify-cancel-single-confirm.json`, `verify-recovery-after-persist.json`, `verify-concurrent-slot-dual-process.json` |
| Ocupado-despues-de-ofrecer | Race post-offer | `verify-busy-slot-race.json` (nombre conservado) |
| Auth unitaria | 27 asserts slots/cancel | `verify-auth-unit.json` (+ `verify-auth-unit-RESULTS.json`; **no** es resultado global) |
| Sim push | Reminders | `verify-reminder-positive.json`, `verify-admin-assign-reminder-path.json` |
| Dispositivo FCM / A06 | ? | **NO PROBADO** |

## Puntos de esta revision

| # | Caso | Resultado | Evidencia |
|---|------|-----------|-----------|
| 1a | Ocupado despues de ofrecer (conservado) | **PASS** | `verify-busy-slot-race.json` |
| 1b | Concurrencia real dual-process (capacidad 1, UNIQUE `idx_rev_appt_open_slot`) | **PASS** | `verify-concurrent-slot-dual-process.json` ? 1 ganador / 1 null; reschedule `slot_taken` conserva cita |
| 2 | Una confirmacion de cancelacion (cita y solicitud) | **PASS** | prepare+`si` ejecuta una vez; re-prepare reutiliza pending; browser: `confirmAsks=1` |
| 3 | Recuperacion tras operacion persistida | **PASS** | `verify-recovery-after-persist.json` ? when exacto, sin "reintentar" |
| 4 | Tarjeta tras cancel solo cita | **PASS** | `when=""`; `preferredWhen` separado; status `open` |
| 5 | Asignacion admin op:2 ? reminder | **PASS** | `verify-admin-assign-reminder-path.json`; sin autoasignacion |
| 6 | Evidencia precisa | **PASS** | capas renombradas; RESULTS auth aislado |

## Variables efectivas (leidas por el codigo)

Ver `CONFIG-EFECTIVA.md`. Incluye `CONCIERGE_TEST_INJECT` / `BUSY_SLOT_AFTER_OFFER` (lab) y camino admin assign.

## No hecho

- Deploy VPS / produccion
- FCM fisico / A06
