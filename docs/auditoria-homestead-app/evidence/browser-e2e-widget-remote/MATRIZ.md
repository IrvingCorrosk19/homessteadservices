# Matriz ? Widget remote E2E (cierre puntos race-closed review)

**SHA base:** `b91b1d2` (`b91b1d2a45a1c0f4277760c79c1ea56892e449d3`)  
**SHA probado (este cierre):** `6c826a1a3b8b7c28fd61efc2ea2c900ec3936ef8`  
**Entorno:** Next `:3095`, n8n `MODE=remote` v4, sim `:8791`, `DATA_DIR=data/agent-dev`  
**Leyenda:** PASS | FAIL | BLOCKED | NO PROBADO

## Capas de evidencia (separadas)

| Capa | Qué demuestra | Archivos |
|------|---------------|----------|
| **Navegador** (Playwright Chromium ? widget UI) | Cancel cita 1×sí; SR abierta sin visita; reload; cancel solicitud 1×sí | `verify-browser-widget-cancel-scopes.json` + `CAPTURAS/cancel-scopes-browser/` + `CORRELACION/cancel-scopes-browser-HS068.json` |
| **API** (fetch `/api/concierge/chat`, sin UI) | Cancel scopes A/B por endpoint; book + card.when | `verify-api-cancel-scopes.json`, `verify-api-slot-path.json` |
| **Endpoint + inject** (turno real) | Fallo reply tras persistir ? recovery con when, sin reintentar, 1 cita | `verify-recovery-via-endpoint.json` (`REPLY_AFTER_PERSIST_FAILURE`) |
| **Funciones** (helpers / unit) | `buildConfirmedRecovery` sin preferred-as-live; cancel once; auth unit | `verify-recovery-after-persist.json` (funciones), `verify-cancel-single-confirm.json`, `verify-auth-unit.json` |
| **HTTP admin** (sesión real) | assign ? op:2 ? reminder PENDING; 401 sin auth | `verify-admin-assign-http.json` |
| **DB / concurrencia** | Dual-process capacidad 1; race post-offer | `verify-concurrent-slot-dual-process.json`, `verify-busy-slot-race.json` |
| **Sim push** | Reminders positivos / path assign | `verify-reminder-positive.json`, `verify-admin-assign-reminder-path.json` |
| **Dispositivo FCM / A06** | ? | **NO PROBADO** |

## Puntos de esta revisión

| # | Caso | Capa | Resultado | Evidencia |
|---|------|------|-----------|-----------|
| 1 | Cancel solo cita + SR abierta sin visita + reload + cancel solicitud (1 confirm c/u) | Navegador | **PASS** | HS-2026-000068 / HA-8735e519; capturas nuevas `CAPTURAS/cancel-scopes-browser/` |
| 1b | Cancel scopes por fetch (no UI) | API | **PASS** | `verify-api-cancel-scopes.json` (renombrado; no es navegador) |
| 2 | Fallo real post-persist via chat + recovery | Endpoint+inject | **PASS** | `verify-recovery-via-endpoint.json` ? when en reply, sin ?reintentar?, 1 cita, `noPreferredAsLive` |
| 3 | Assign admin HTTP op:2 ? reminder; reject sin auth | HTTP admin | **PASS** | `verify-admin-assign-http.json` ? 401 unauth; assign 200; PENDING op:2 |
| ? | Concurrencia dual-process (conservada) | DB | **PASS** | `verify-concurrent-slot-dual-process.json` |
| ? | Ocupado-después-de-ofrecer (conservada) | DB | **PASS** | `verify-busy-slot-race.json` |

## No hecho

- Deploy VPS / producción
- FCM físico / A06
