# Resultado de despliegue controlado — `eef0bfb`

Fecha (Panama): 2026-10-18 ~06:20–06:26  
Autorizado en chat. FCM real / A06: **NO PROBADOS** (sin cambio).

## 1) SHA e imagen desplegados

| Campo | Valor |
|-------|--------|
| `DEPLOYED_SHA` | `eef0bfbaa59e31c0e906eb0760e24e29d30392ff` |
| Imagen running | `sha256:535037c763c6372b9b120bb4a7c26734d681a550532ed22cff677082f8b231e7` |
| Health | healthy |
| Tag rollback previo | `homestead-homestead_web:pre-booking-coherence-20261018-062151` (= `81f7069b…`) |

## 2) Backup

| Campo | Valor |
|-------|--------|
| Path | `/opt/backups/concierge-n8n-pre-20261018-062044` |
| Integridad SQLite | **ok** (`SQLITE_INTEGRITY ok` / `manifest.integrity=ok`) |
| sha256 (prefijo) | `59bb3a3e26fee580…` |
| Conteos pre | SR 25 · appts 18 · conv 59 |
| n8n | dump + export 18 workflows OK |

## 3) Workflows y config efectiva (sanitizada)

| Item | Estado |
|------|--------|
| Concierge v2 `CAxj8CqpOL01WC9L` | **active** · webhook `homestead-concierge-turn` |
| Agent Turn v4 `hxLOegc5SSxH4cay` | **active** · webhook `homestead-concierge-turn-v4` |
| Auth v4 | unauth **403** · auth header **200** |
| `AI_CONCIERGE_ENGINE` | `n8n` |
| `AI_CONCIERGE_N8N_MODE` | `remote` |
| `AI_CONCIERGE_AGENT_VERSION` | **`v4`** (tras fase E; fase C fue `v2`) |
| `N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL` | SET (`http://n8n:5678/webhook/homestead-concierge-turn-v4`) |
| `AI_CONCIERGE_TURN_TIMEOUT_MS` | `90000` |
| `agent_turn` en imagen | yes |
| Compose | añadido passthrough `AI_CONCIERGE_AGENT_VERSION` + `N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL` |

## 4) Pines de conversación (post-smoke)

| engine | agent_version | count |
|--------|---------------|------:|
| (empty) | (empty) | 17 |
| n8n | (empty) | 42 |
| n8n | v4 | 2 |

Existentes sin reescritura masiva; las 2 v4 son smokes nuevos.

## 5) Smokes sintéticos

Evidencia: `smoke-eef0bfb.json` / `.log`

| Paso | Resultado |
|------|-----------|
| Nueva conv pin `v4` | PASS |
| Reserva slot ofrecido | PASS (`HS-2026-000143` / `HA-2e8a1c49` / `2026-10-19 14:00`) |
| Corrección → El Cangrejo (DB) | PASS · 1 sola cita · slot preservado |
| Turno dirección vía n8n | timeout una vez (mensaje recuperable); DB ya coherente |
| Cancel solo cita | PASS · request abierta |
| Cancel solicitud | PASS · slots liberados |

### Limpieza

| Lead | Appt | Estado final |
|------|------|----------------|
| HS-2026-000142 | HA-4e83c2fc | ambos CANCELLED (142 quedó a medias en 1er intento) |
| HS-2026-000143 | HA-2e8a1c49 | ambos CANCELLED |
| Outbox PENDING `appointment.cancelled` 143 | cancelado en outbox | |

### Aislamiento de notificaciones — hallazgo

Se intentó `utm.hs_test=1` + nombre `WAVE-A-TEST…`. El lead persistió `name=WAVE` y **`is_test=0`**, así que **sí se encoló/entregó** `service_request.created` (outbox DELIVERED) hacia el canal Telegram/ops para 142 y 143.

- No se desactivó el WF Telegram de clientes.  
- Marcado `is_test=1` a posteriori en esos dos leads (no revierte un Telegram ya enviado).  
- Pendiente operativo: confirmar en canal ops que se ignoren esos dos avisos sintéticos.

Esquema: columna `service_requests.conversation_id` **añadida en runtime** tras el smoke (migración aditiva).

## 6) Estado final

**Despliegue Concierge `eef0bfb` activo con desired=v4.**  
Producción web = imagen candidata. v2 y v4 activos. SQLite conservada.

## 7) Pendientes

| Ítem | Estado |
|------|--------|
| FCM real / recepción A06 | **NO PROBADOS** |
| Aviso ops por Telegram de smokes 142/143 | revisar/ignorar |
| Propagación fiable `is_test` en path agent_turn (nombre truncado) | mejora futura; no bloquea deploy |
| `conversation_id` en leads smoke previos | columna ya existe; leads viejos pueden quedar `''` |
