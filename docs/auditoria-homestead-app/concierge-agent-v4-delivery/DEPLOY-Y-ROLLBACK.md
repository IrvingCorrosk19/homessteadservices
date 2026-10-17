# DEPLOY Y ROLLBACK — NO EJECUTADO EN ESTA ETAPA

## Canario obligatorio (path distinto de v2)

| Versión | Webhook path | Env URL |
|---------|--------------|---------|
| v2 Switch | `homestead-concierge-turn` | `N8N_CONCIERGE_TURN_WEBHOOK_URL` |
| v4 Agent | `homestead-concierge-turn-v4` | `N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL` |

`AI_CONCIERGE_ENGINE=n8n` **no** distingue v2 de v4. La selección es:

1. Columna `concierge_conversations.agent_version` (`v2` | `v4`), pineada en el primer turno n8n.
2. `AI_CONCIERGE_AGENT_VERSION=v4` (default) solo aplica a conversaciones **nuevas** sin pin.
3. Remote: `resolveRemoteWebhookUrl` usa la URL v4 si `agent_version=v4` y la env está definida; si no, cae a la URL v2 (misconfig explícita en canario).

**Prohibido** activar el WF v4 sobre el mismo path que v2 y “apagar v2 después”. Eso corta conversaciones mid-flight.

## Preparación (cuando se autorice)

1. `sh deploy/vps/backup-before-concierge-n8n.sh` (backup SQLite + export WF). **No** restaurar ese backup sobre datos nuevos al hacer rollback.
2. Build imagen con label `GIT_SHA=$(git rev-parse HEAD)` y `CONCIERGE_BUILD_MARKER=v4.1-agent-auth`.
3. Importar **inactivo** `n8n/homestead-n8n-concierge-agent-turn-v4-canary.json` (path `homestead-concierge-turn-v4`).
4. Dejar el WF Switch v2 **activo** en su path actual.
5. Env canario:
   - `AI_CONCIERGE_ENGINE=n8n`
   - `AI_CONCIERGE_N8N_MODE=remote`
   - `AI_CONCIERGE_AGENT_VERSION=v4`
   - `N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL=…/webhook/homestead-concierge-turn-v4`
   - `N8N_CONCIERGE_TURN_WEBHOOK_URL` sigue apuntando a v2 para conversaciones pineadas v2
   - timeout ≥90000, secret alineado
6. Activar solo el WF v4 canario. Conversaciones nuevas reciben `agent_version=v4`. Threads existentes sin pin con trabajo previo permanecen en engine legacy; threads n8n v2 siguen v2.
7. Solo tras canario OK: ampliar tráfico de **nuevas** conversaciones. No reescribir pins.

## Rollback (preserva ambas versiones)

- Desactivar WF v4 canario **o** quitar `N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL` y poner `AI_CONCIERGE_AGENT_VERSION=v2` para **nuevas**.
- Conversaciones ya pineadas a `v4` siguen resolviendo a la URL v4 si existe; si el WF v4 está off, fallan de forma visible (recovery) sin migrar silenciosamente a Switch.
- Alternativa global: `AI_CONCIERGE_ENGINE=legacy` para nuevas; pines n8n existentes no se borran.
- **No** restaurar SQLite antigua sobre HS/citas nuevas.
- Turnos `DONE` no se degradan a `FAILED`/`TIMED_OUT` por ACK perdido (`updateTurn` + reconcile en coordinator).

## Identificación de imagen

No atribuir SHA solo por `Created`. Registrar digest/label en build.
