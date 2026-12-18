# Control Push A06 E2E — 2026-10-03/04

## Alcance
Registros controlados `op:2` / A06 únicamente. No se desactivó la exclusión global de pruebas. Automation outbox del fixture scrubbed; sin Meta/WhatsApp a clientes.

## Identificadores
| Campo | Valor |
| --- | --- |
| Solicitud | `HS-2026-000125` |
| Cita | `HA-A06-E2E-mut8l8x5` |
| Subject | `op:2` |
| Offset | `30m` / America/Panama |
| APK A06 | `1.2.2` / versionCode `17` |
| Device | SM-A065M `R8YYA17KR3V` |
| API detalle | `GET /api/admin/service-requests/HS-2026-000125` → 200 |

## Informe separado (criterio obligatorio)

### 1) Solicitud guardada
**PASS** — Fixture `is_test=0` `HS-2026-000125` en prod DB (`NEW`, plumbing, mensaje CONTROLLED A06-ONLY).

### 2) Cita confirmada
**PASS** — `HA-A06-E2E-mut8l8x5` CONFIRMED → asignada `Irvin` → reminder PENDING (30m). Cancel → pending=0; reschedule → exactamente 1 pending. Visible en detalle como `RESCHEDULED` 2026-10-03 23:03.

### 3) Aviso recibido (nueva solicitud)
| Capa | Resultado |
| --- | --- |
| Outbox → n8n → FCM accept | **PASS** — HTTP 200 / `fcmAccepted` (≠ recepción física) |
| Recepción física A06 (app cerrada `am kill`) | **PASS** — shade: `Nueva solicitud` / `Homestead · HS-2026-000125`, canal `homestead_control_alerts` |
| Tap aviso → misma solicitud sin pantalla roja | **PASS** — detalle `HS-2026-000125` / `A06 Push E2E…` / plumbing NEW; sin `invalid_id` / `Reintentar` / Exception. Evidencia: `phone/11-req-after.xml` + `.png` |

### 4) Recordatorio recibido
| Capa | Resultado |
| --- | --- |
| Outbox → n8n → FCM accept | **PASS** — HTTP 200 / `fcmAccepted` (≠ recepción física) |
| Cancel/reprog sin duplicados | **PASS** — pendingAfterCancel=0; pendingAfterReschedule=1 |
| Recepción física A06 | **PASS** — shade: `Recordatorio de cita` |
| Tap → destino Agenda | **PASS** — abre tab Agenda (America/Panama). Evidencia: `phone/10-rem-after.xml` |

## Código local asociado (pendiente deploy VPS)
- Slot same-turn: `SLOT_SELECTED_CONTINUE_BOOK` (sin early “reviso y confirmo” si ready)
- Reminder sync/cancel en `concierge-tools` + `service-request-cancellation`
- Scripts: `scripts/hs-a06-push-e2e.js`, `scripts/control-push-a06-e2e.mjs`, `scripts/slot-same-turn-book-behavior.ts`

## No declarado
Deploy de este código local al VPS en esta corrida; certificación producción completa.
