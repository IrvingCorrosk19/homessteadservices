# Inventario — Telegram operativo (solicitudes/agenda) vs Control Push vs contenido

Fecha: 2026-10-18 · Prod image `sha256:535037c7…` (SHA web `eef0bfb` al inicio de esta tarea)

## 1. Telegram operativo (solicitudes + agenda) — a retirar

| Ruta | Código / canal | Destino |
| --- | --- | --- |
| Nueva solicitud | `automation_outbox` `service_request.created` → `postN8nPayload` → `N8N_HOMESTEAD_WEBHOOK_URL` (n8n homestead-service-request) | Chat primario `HOMESTEAD_TELEGRAM_CHAT_ID` |
| Fan-out solicitud | Tras n8n OK: `fanOutServiceRequestTelegram` | Operadores `notify_requests` (excluye primario) |
| Solicitud cancelada | outbox `service_request.cancelled` → `fanOutServiceRequestCancelledTelegram` | `notify_requests` |
| Cita CONFIRMADA / REPROGRAMADA / CANCELADA / REMINDER | `notifyAppointmentEvent` (`revenue-telegram.ts`) vía concierge-tools, appointment routes, outbox `appointment.cancelled`, `runAppointmentReminders` | `notify_appointments` / admin chats |
| Reintentos | `drainAutomationOutbox` sobre PENDING/FAILED outbox | Mismos destinos Telegram |

**No** usa `N8N_CONTROL_PUSH_WEBHOOK_URL`.

## 2. Control Push (reemplazo) — conservar

| Evento | Código | Destino |
| --- | --- | --- |
| Nueva solicitud | `enqueueNewRequestPush` → `control_push_outbox` → `drainControlPushOutbox` → `N8N_CONTROL_PUSH_WEBHOOK_URL` → FCM | Solo `CONTROL_PUSH_SUBJECT_ID` (prod: `op:2`) |
| Recordatorio cita | `syncAppointmentPushReminder` → `control_push_reminders` → enqueue `control.push.appointment_reminder` | Mismo subject si `assignedTo` ∈ aliases |
| Cancel/reprog | `cancelAppointmentPushReminders` / resync revision | Invalida PENDING/CLAIMED previos |

Env prod verificado: `CONTROL_PUSH_ENABLED=true`, `CONTROL_PUSH_SUBJECT_ID=op:2`, webhook Control configurado, 3 tokens Android activos para `op:2` (último `last_seen` 2026-10-17).

## 3. Telegram de contenido / Meta — no tocar

- Webhook contenido: `TELEGRAM_EXPECTED_WEBHOOK_URL` → homestead-content-studio
- `content-handler`, aprobaciones, publicaciones Meta
- Prefs `notify_content`
- Bot token / credenciales n8n compartidas

## 4. Otros Telegram operativo (fuera de este alcance)

Lead rescue, SLA, daily brief (`deliverOpsEvent` / `ops.telegram.alert`) — **no** se desactivan con este corte (solo solicitudes + agenda).

## 5. Corte selectivo preparado

Flag: `OPS_TELEGRAM_ENABLED=false`

- Skips: n8n SR Telegram, fan-out SR, `notifyAppointmentEvent`, `notifyN8n`
- Mantiene: `AUTOMATION_DISPATCH_ENABLED`, outbox drain → DELIVERED con `cause=ops_telegram_disabled`, Control Push, content Telegram, token bot
- No desactiva workflows n8n globales ni Control Push webhook
