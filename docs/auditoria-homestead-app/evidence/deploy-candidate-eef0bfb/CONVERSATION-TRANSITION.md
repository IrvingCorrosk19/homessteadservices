# Transición de conversaciones — motor / `agent_version` (candidato `eef0bfb`)

Verificado en local (DATA_DIR aislado): `verify-agent-version-pin.json` → **PASS**.

## Modelo de pines

| Campo | Significado |
|-------|-------------|
| `engine` | `legacy` (in-process) vs `n8n` (webhook). Se pinnea al primer turno con desired engine y **queda sticky**. |
| `agent_version` | `v2` (Switch / webhook clásico) vs `v4` (`agent_turn` + webhook `homestead-concierge-turn-v4`). Se pinnea una vez; **no se puede flippear** (`agent_version_pinned`). |

### Columna aditiva `agent_version`

- Aplicada en runtime (`ALTER TABLE … ADD COLUMN agent_version TEXT NOT NULL DEFAULT ''`) al primer uso del código nuevo (`turn-store.ts`).
- Filas existentes reciben `''` (sin versión); el **siguiente turno** con desired `v4` pinnea `v4` si `engine=n8n` y aún vacío.
- Prod hoy: columna **ausente** (`agent_version_col=0`); 17 `(empty)` engine + 42 `n8n`.

### Workflows

| Versión | Webhook / WF |
|---------|----------------|
| v2 | `homestead-concierge-turn` → `CAxj8CqpOL01WC9L` (prod activo hoy) |
| v4 | `homestead-concierge-turn-v4` → WF a importar (JSON repo) → HTTP `agent_turn` |

### Turnos en ejecución durante el cambio

Un recreate de `homestead_web` puede cortar un HTTP en vuelo (reintento de cliente). El pin sticky evita cambiar de versión a mitad de un tool loop ya pinneado.

## Clases de conversación

| Clase | Comportamiento con desired=`n8n` + `AI_CONCIERGE_AGENT_VERSION=v4` |
|-------|---------------------------------------------------------------------|
| Nueva (sin trabajo previo) | Pin `engine=n8n` + `agent_version=v4` → workflow v4 |
| Con mensajes previos y sin pin de engine | Se trata como **prior work** → permanece **`legacy`** (no se fuerza n8n) |
| Ya `engine=n8n` sin `agent_version` | Al siguiente turno el código pinnea `agent_version` al desired (`v4` si flag=v4) |
| Ya pinned `v2` | Sigue en v2 aunque desired sea v4 |
| Ya pinned `v4` | Sigue en v4 aunque se baje desired a v2 |

## Rollback — qué ocurre con chats ya iniciados en v4

**No asumir** que volver a la imagen anterior (`d104ad6` / `81f7069b…`) sirve esos chats.

| Acción de rollback | Chats nuevos post-rollback | Chats ya pinned `v4` en SQLite | Datos (solicitudes/citas) |
|--------------------|----------------------------|-------------------------------|---------------------------|
| Bajar flag a `v2` / desactivar solo workflow v4, **misma imagen** `eef0bfb` | Nuevos pueden ir a v2 | Siguen pidiendo v4 → fallan o degradan si no hay webhook/`agent_turn` | **Se conservan** (no tocar SQLite) |
| Recreate con imagen anterior **sin** `agent_turn` | Legacy/v2 según código viejo | Pins `v4` en DB **permanecen**; código viejo **no** implementa el path → errores recuperables / handoff, no “compatibilidad silenciosa” | **Se conservan** |
| Restaurar backup SQLite pre-deploy | Pierde datos posteriores | N/A | **Prohibido** salvo DR acordado |

### Reglas operativas

1. **Backup** antes de migrar (SQLite + dump n8n + runtime tags) — solo para DR, no para rollback rutinario.
2. Conservar SQLite y datos nuevos al hacer rollback de imagen/flags.
3. Para chats v4 huérfanos tras rollback de imagen: mantener workflow v4 **o** atender manualmente; no reescribir pines en masa sin plan.
4. Orden de activación: importar/activar webhook v4 → set `N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL` → recreate web con candidata → smokes.

## Evidencia local de pines

Ver `verify-agent-version-pin.json`: fresh→n8n+v4; v4 no flip a v2; prior-work→legacy; engine sticky.
