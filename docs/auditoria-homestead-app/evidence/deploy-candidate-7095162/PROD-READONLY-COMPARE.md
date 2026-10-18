# Comparación solo lectura — producción vs candidato `7095162`

Probe: `2026-10-17T21:26:49-05:00` (America/Panama) · SSH `homestead-vps` · sin mutaciones.

## Identidad producción

| Item | Valor |
|------|--------|
| `DEPLOYED_SHA` | `d104ad6` |
| Imagen | `homestead-homestead_web` · `sha256:81f7069b371e702ddaf65a4ca617295878bca243d0b8db026d219849b88ff7f1` |
| Creada | `2026-10-17T07:48:10Z` |
| Health | running |

## Config Homestead (valores no secretos)

| Clave | Producción hoy | Candidato / objetivo post-deploy |
|-------|----------------|----------------------------------|
| `AI_CONCIERGE_ENABLED` | `true` | `true` |
| `AI_CONCIERGE_ENGINE` | `n8n` | `n8n` (ya live) |
| `AI_CONCIERGE_N8N_MODE` | `remote` | `remote` |
| `AI_CONCIERGE_AGENT_VERSION` | **MISSING** (código nuevo default **v4**) | **SET `v4`** tras import workflow v4 |
| `AI_CONCIERGE_DRY_RUN` | `false` | `false` |
| `AI_CONCIERGE_CREATE_LEADS` | `true` | `true` |
| `AI_CONCIERGE_TURN_TIMEOUT_MS` | `45000` | subir a `90000` recomendado (agent loop) |
| `N8N_CONCIERGE_TURN_WEBHOOK_URL` | `n8n:5678/webhook/homestead-concierge-turn` | conservar (v2 / pinned) |
| `N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL` | **MISSING** | **SET** `http://n8n:5678/webhook/homestead-concierge-turn-v4` |
| `N8N_CONTROL_PUSH_WEBHOOK_URL` | `n8n:5678/webhook/homestead-control-push` | sin cambio |
| Destinos sim `127.0.0.1:8791` / `agent-dev` | no en prod | no en imagen candidata |

Secretos presentes (solo SET/len): `CONCIERGE_INTERNAL_SECRET`, `OPENAI_API_KEY`, admin, webhook secrets.

## Código en imagen

| Marker | Producción `d104ad6` | Candidato `7095162`+overlays |
|--------|----------------------|------------------------------|
| `agent-turn.ts` | **absent** | **present** |
| `business-tools.ts` | present (sin guard live-visit del SHA) | present + `alreadyScheduled` / heal |
| `resolveLiveVisit` / reconcile | no | sí |
| Workflow JSON v4 en tree | n/a en runtime | `n8n/homestead-n8n-concierge-agent-turn.json` |

## SQLite (readonly)

| Tabla | Count | Notas |
|-------|------:|-------|
| `concierge_conversations` | 59 | cols incluyen `engine`, `state_version`; **sin** `agent_version` aún |
| `engine` dist | `(empty)=17`, `n8n=42` | vacíos = legacy/no pin |
| `revenue_appointments` | 18 | open≈5 |
| `service_requests` | 25 | |
| `concierge_messages` | 416 | |
| integrity | ok | |

Migración `agent_version` es **aditiva** (`ALTER TABLE … DEFAULT ''`) al primer uso del código nuevo — no reescribe citas/solicitudes.

## n8n

| Item | Producción |
|------|------------|
| Workflow Concierge activo | `HOMESTEAD — Concierge Turn Coordinator (prod v2)` id `CAxj8CqpOL01WC9L` **active** |
| Webhook | `POST homestead-concierge-turn` → ese WF |
| Workflow Agent v4 | **no existe** en n8n |
| Variables (`variables.key`) | `HOMESTEAD_INTERNAL_BASE`, FCM/Telegram keys… · **sin** secret Concierge en `$vars` (credential Header Auth) |

## Qué cambiará exactamente al autorizar

1. **Imagen `homestead_web`** → `candidate-7095162` (código agent-turn + book guard + reconcile).
2. **Env Homestead:** añadir `N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL`, `AI_CONCIERGE_AGENT_VERSION=v4`, timeout 90s (recomendado).
3. **n8n:** importar workflow v4 **ruta propia** `homestead-concierge-turn-v4` + Header Auth (mismo credential); activar tras preflight.
4. **SQLite:** solo columnas nuevas opcionales (`agent_version`); **no** restore de backup.
5. **Conversaciones:** ver plan — pin `engine` / futuro pin `agent_version`.

## Qué NO cambia

- Control Push / FCM webhook path
- Telegram / Content Studio workflows
- Datos de solicitudes/citas existentes (salvo metadata de pin)
- Destinos de laboratorio / injects
