# Plan ejecutable — despliegue candidato `7095162` (**superseded**)

> **Autorizar `eef0bfb`**, no este SHA. Overlays de build ya están en commit  
> `eef0bfbaa59e31c0e906eb0760e24e29d30392ff` · digest  
> `sha256:535037c763c6372b9b120bb4a7c26734d681a550532ed22cff677082f8b231e7`.  
> Plan vigente: `../deploy-candidate-eef0bfb/PLAN-DESPLIEGUE.md`.

**No ejecutar hasta autorización explícita.** Producción hoy: `d104ad6` / imagen `81f7069b…`.

## 0) Precondiciones

- [ ] Autorización escrita del candidato + overlays de build (o commit de build-unblock previo).
- [ ] Imagen `homestead-homestead_web:candidate-7095162` presente en VPS (`sha256:eabbfb2ba0f5bed4009d770cdd91a00968e8cea21cae691ba3ac17a36c7f9765`).
- [ ] Credential n8n **Homestead Concierge Internal** (httpHeaderAuth) vigente.
- [ ] `$vars.HOMESTEAD_INTERNAL_BASE=http://homestead_web:3000` (ya presente).

## 1) Backup consistente (antes del primer cambio)

```bash
sh /opt/apps/homestead/deploy/vps/backup-before-concierge-n8n.sh
# Esperar: BACKUP_DIR=/opt/backups/concierge-n8n-pre-<stamp>
# Verificar: SQLITE_INTEGRITY ok + N8N_DUMP + previous-runtime.txt
```

Conservar path del backup en el ticket. **No** se usará para rollback rutinario sobre datos nuevos.

## 2) Workflow v4 — ruta propia + autenticación

Archivo: `n8n/homestead-n8n-concierge-agent-turn.json`  
Path webhook: **`homestead-concierge-turn-v4`** (no reutilizar `homestead-concierge-turn`).

1. Importar **inactivo** en n8n (UI o CLI).
2. Bind credential Header Auth a Webhook + HTTP Request `agent_turn`.
3. URL tool: `$vars.HOMESTEAD_INTERNAL_BASE` + `/api/internal/concierge/agent_turn`.
4. Preflight sin activar tráfico:
   - Unauth webhook → **403**
   - Auth header OK → 200/ack
5. Activar workflow v4.
6. Dejar **prod v2** activo hasta validar v4 (pinned v2 pueden seguir).

## 3) Tratamiento conversaciones existentes vs nuevas

| Clase | Comportamiento |
|-------|----------------|
| `engine` vacío / legacy (17 hoy) | Siguen **legacy** in-process (pin existente) |
| `engine=n8n` sin `agent_version` (42 hoy) | Tras deploy, al **siguiente turno** el código pinnea `agent_version` al desired (`v4` si flag=v4) y usa webhook v4 **si URL está set**; si v4 URL falta, cae al webhook v2 con pin v4 (evitar — por eso URL es obligatoria **antes** del recreate) |
| Nuevas conversaciones | Pin `engine=n8n` + `agent_version=v4` → workflow v4 |
| Ya pinned v2 (cuando exista columna) | Permanecen en v2 |

**Orden crítico:** setear `N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL` **antes** de recrear `homestead_web` con la imagen nueva.

Opcional canary: primero `AI_CONCIERGE_AGENT_VERSION=v2` (solo ship código) y flip a `v4` en fase 2 — el fix de coherencia **requiere** path `agent_turn` (v4).

## 4) Activación controlada (código)

En `/opt/apps/homestead/deploy/vps/.env` (sin volcar secretos):

```bash
# Añadir / upsert
AI_CONCIERGE_AGENT_VERSION=v4
N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL=http://n8n:5678/webhook/homestead-concierge-turn-v4
AI_CONCIERGE_TURN_TIMEOUT_MS=90000
# Mantener
AI_CONCIERGE_ENGINE=n8n
AI_CONCIERGE_N8N_MODE=remote
AI_CONCIERGE_DRY_RUN=false
```

Tag rollback imagen actual:

```bash
STAMP=$(TZ=America/Panama date +%Y%m%d-%H%M%S)
docker tag homestead-homestead_web:latest "homestead-homestead_web:pre-booking-coherence-$STAMP"
# o tag desde ID actual 81f7069b…
```

Recreate **solo** web con candidata:

```bash
cd /opt/apps/homestead/deploy/vps
docker tag homestead-homestead_web:candidate-7095162 homestead-homestead_web:latest
# Asegurar compose usa esa tag; luego:
docker compose --project-name homestead up -d --no-deps --force-recreate homestead_web
echo 7095162a8783a08d0300864c6866b67f331a48b9 > /opt/apps/homestead/DEPLOYED_SHA
```

Esperar health `running healthy` + `curl` loopback `/api/health` 200.

## 5) Comprobaciones posteriores (VPS — pendientes hasta autorizar)

1. `sh deploy/vps/readonly-concierge-status.sh`
2. `sh deploy/vps/preflight-concierge-n8n.sh`
3. Chat smoke (1 conversación **nueva**): problema → datos → reservar → “confirmo zona” → corrección dirección → reload  
   - 1 cita · when estable · reply/card/DB coherentes · sin rebook
4. Conversación **antigua** `engine=n8n`: un turno benigno; verificar pin `agent_version` y que no duplique citas
5. Confirmar workflow v2 sigue para cualquier pin v2 futuro; Control Push intacto
6. Revisar logs: `ConciergePostPersistReplyFailed` no debe tumbar la cita

## 6) Rollback (conserva solicitudes/citas nuevas)

**A — Solo motor / flags (preferido si v4 falla pero imagen ok):**

```bash
CONFIRM=YES sh deploy/vps/rollback-concierge-n8n-engine.sh
# NEW → legacy; pinned n8n se mantienen; NO tocar SQLite
```

O bajar desired: `AI_CONCIERGE_AGENT_VERSION=v2` + recreate web (pinned v4 siguen v4).

**B — Imagen anterior (código):**

```bash
docker tag homestead-homestead_web:pre-booking-coherence-<STAMP> homestead-homestead_web:latest
cd /opt/apps/homestead/deploy/vps
docker compose --project-name homestead up -d --no-deps --force-recreate homestead_web
# Restaurar DEPLOYED_SHA=d104ad6 si aplica
```

**C — Workflow:** desactivar solo v4; dejar v2 activo.

### Prohibido

- Restaurar `homestead.sqlite` del backup pre-deploy **sobre** datos posteriores.
- `pg_restore` ciego de n8n sobre ejecuciones nuevas salvo DR acordado.
- Flip silencioso de engine durante outage n8n (usar reconcile runbook).

## 7) Separación de validaciones

Ver `VALIDACION.md`.
