# Comparación producción → candidato (solo lectura)

Probe: `2026-10-17T22:15:52-05:00` America/Panama · SSH `homestead-vps` · **sin mutaciones**.

## Identidad actual (prod)

| Item | Valor |
|------|--------|
| `DEPLOYED_SHA` | `d104ad6` |
| Image ID | `sha256:81f7069b371e702ddaf65a4ca617295878bca243d0b8db026d219849b88ff7f1` |
| Status | running / healthy |
| `agent_turn` en imagen | **no** |
| `supervised-improvement` | **no** |

## Config efectiva (sin secretos)

| Clave | Actual | Candidato / efecto |
|-------|--------|--------------------|
| `AI_CONCIERGE_ENGINE` | `n8n` | igual |
| `AI_CONCIERGE_N8N_MODE` | `remote` | igual |
| `AI_CONCIERGE_AGENT_VERSION` | **MISSING** | **SET `v4`** tras workflow v4 |
| `N8N_CONCIERGE_TURN_WEBHOOK_URL` | SET (v2) | conservar |
| `N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL` | **MISSING** | **SET** `http://n8n:5678/webhook/homestead-concierge-turn-v4` |
| `AI_CONCIERGE_TURN_TIMEOUT_MS` | `45000` | `90000` recomendado |
| `N8N_CONTROL_PUSH_WEBHOOK_URL` | SET | sin cambio |
| Secrets internos / OpenAI | SET | suministrados por compose/env host, no por imagen |

## SQLite (agregados; sin PII)

| Item | Actual | Candidato / efecto |
|------|--------|--------------------|
| integrity | ok | se conserva |
| conversaciones | 59 | pines futuros; sin rewrite masivo |
| `engine` | `(empty)=17`, `n8n=42` | empty→legacy sticky; n8n reciben `agent_version` al próximo turno |
| columna `agent_version` | **0** (ausente) | **aditiva** `DEFAULT ''` al primer uso del código nuevo |
| `service_requests.conversation_id` | **ausente (0)** | migración aditiva al deploy; leads nuevos quedan vinculados |
| solicitudes / citas | 25 / 18 | **conservar**; no restore backup encima |

## n8n compartido

| Item | Actual | Candidato |
|------|--------|-----------|
| Concierge v2 | `CAxj8CqpOL01WC9L` **active** · webhook `homestead-concierge-turn` | **dejar activo** |
| Agent v4 | **no existe** | importar JSON repo · path `homestead-concierge-turn-v4` + Header Auth |
| Control Push / Content / Telegram | activos (otros WF) | **no tocar** |
| `$vars.HOMESTEAD_INTERNAL_BASE` | presente (probe previo) | `http://homestead_web:3000` → `/api/internal/concierge/agent_turn` |

## Actual → candidato → efecto esperado

1. **Imagen web** `81f7069b…` → `535037c7…` (`eef0bfb`): aparece `agent_turn`, book-guard, reconcile, supervised.  
2. **Env**: URL v4 + desired `v4` + timeout.  
3. **SQLite**: columnas aditivas; conversaciones existentes conservan engine; nuevas → v4.  
4. **n8n**: solo añade WF v4; v2 sigue para pins v2 / transición.  
5. **Datos de negocio**: solicitudes/citas existentes intactas; smokes usan IDs sintéticos.

## Recursos

- Imagen candidata ya en VPS (`candidate-eef0bfb`).  
- Disco/backups: script `backup-before-concierge-n8n.sh` disponible.  
- No recrear stack completo ni reiniciar n8n salvo fallo demostrado.
