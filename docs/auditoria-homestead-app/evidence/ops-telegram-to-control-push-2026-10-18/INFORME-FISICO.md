# Control Push físico + retirada Telegram ops — 2026-10-18

## Dispositivo / APK / backend

| Ítem | Valor |
| --- | --- |
| ADB | `R8YYA17KR3V` device · `SM-A065M` / a06 |
| APK | `lat.homestead.control` **1.2.2+17** |
| Subject | `op:2` |
| Token esta instalación | hash prefix `db721756c0e3` (no se imprime el token) |
| Targeting | **1** token (otros 2 activos omitidos en FCM) |
| Backend pre-deploy | image `sha256:535037c7…` · SHA `eef0bfb` |

## Pruebas físicas (PASS)

| Caso | Resultado | Evidencia |
| --- | --- | --- |
| Nueva solicitud FG | **PASS** | Shade `HS-2026-000144` · `phone/12-bg-shade.png` |
| Nueva solicitud BG (HOME) | **PASS** | Shade `HS-2026-000145` · mismo PNG + dumpsys |
| Retirada de recientes (no force-stop) | **PASS** | `pidof` vacío tras swipe; push `HS-2026-000146` |
| Tap → detalle sin pantalla roja | **PASS** | `phone/21-after-tap-144.png` detalle `HS-2026-000145` (sin Reintentar/invalid_id) |
| Recordatorio cita asignada op:2 | **PASS** | Shade `Recordatorio de cita` · `2026-10-18 · 08:02` · `phone/40-rem-shade.png` |
| Cancel/reprog invalida reminder | **PASS** | backend `pendingAfterCancel=0` → `pendingAfterReschedule=1` · cita `HA-A06-E2E-mvds0gf3` |
| Sin duplicados mismo evento | **PASS** | Un FCM por idempotency; IDs distintos por fase |
| Cita visible en detalle | **PASS** | `phone/51-after-rem-tap.png` · `HA-A06-E2E-mvds0gf3` RESCHEDULED 08:02 |

Nota: FCM HTTP 200 ≠ físico; el cierre usa shade PNG + dumpsys + detalle tras tap.

## Fixtures usados

`HS-2026-000144` … `000147`, citas `HA-A06-E2E-*` — sintéticos, automation_outbox scrubbed (sin Telegram ops / clientes durante la prueba).
