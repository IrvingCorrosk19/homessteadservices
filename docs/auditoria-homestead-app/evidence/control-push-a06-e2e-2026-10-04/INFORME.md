# Control Push A06 E2E — 2026-10-04 (re-verificación)

## Alcance
Registros controlados `op:2` / A06. Sin desactivar exclusión global de pruebas. Automation outbox scrubbed. Sin avisos a clientes.

## IDs
| | |
| --- | --- |
| Solicitud | `HS-2026-000127` |
| Cita | `HA-A06-E2E-mutrq92l` |
| Subject | `op:2` |
| Offset | `30m` America/Panama |
| APK | `1.2.2` / 17 · `R8YYA17KR3V` |

## Informe separado

### Solicitud guardada
**PASS** — `HS-2026-000127` `is_test=0`, NEW, plumbing. Un solo outbox `control.push.new_request`.

### Cita confirmada
**PASS** — Asignada `Irvin` → reminder PENDING 30m. Cancel → pending=0. Reschedule → pending=1 (`2026-10-04 07:59`).

### Aviso recibido
| | |
| --- | --- |
| Backend outbox→n8n→FCM | PASS HTTP 200 / fcmAccepted (**≠ físico**) |
| Físico A06 app cerrada (`am kill`) | **PASS** shade `Nueva solicitud` / `Homestead · HS-2026-000127` |
| Tap → misma solicitud sin red screen | **PASS** detalle `HS-2026-000127` + cita relacionada; sin `invalid_id`/`Reintentar` (`phone/07-req-detail.*`) |

### Recordatorio recibido
| | |
| --- | --- |
| Backend | PASS HTTP 200 / fcmAccepted (**≠ físico**) |
| Cancel/reprog sin dupes | PASS |
| Físico A06 | **PASS** shade `Recordatorio de cita` / `07:59 (Panamá)` |
| Tap → destino | **PASS** Agenda + `HA-A06` + America/Panama (`phone/05-rem-after.*`) |
