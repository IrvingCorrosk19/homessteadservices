# PLAN-DESPLIEGUE — candidato `eef0bfb` (NO EJECUTAR sin autorización)

**Producción hoy:** `d104ad6` / `sha256:81f7069b371e702ddaf65a4ca617295878bca243d0b8db026d219849b88ff7f1`  
**Candidato:** `eef0bfbaa59e31c0e906eb0760e24e29d30392ff` / `sha256:535037c763c6372b9b120bb4a7c26734d681a550532ed22cff677082f8b231e7`

No secretos literales. No recrear stack completo. No reiniciar n8n compartido sin necesidad. No tocar Meta/campañas/otros proyectos.

**Default de código:** si `AI_CONCIERGE_AGENT_VERSION` no está seteada, el binario trata desired como **`v4`**. Por eso el primer recreate del backend debe inyectar **`v2` explícitamente** hasta que el workflow v4 esté verificado.

**Compose:** `deploy/vps/docker-compose.yml` **no declara** hoy `AI_CONCIERGE_AGENT_VERSION` ni `N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL`. Editar solo `.env` **no basta** — hay que añadir esas claves al bloque `environment:` de `homestead_web` y recreate. Verificar siempre con `docker exec homestead_web printenv …`.

---

## Orden de activación (sin ventana rota)

```
A  Backup + integridad real
B  Preparar Compose/env + workflow v4 (inactivo); desired queda en v2
C  Desplegar imagen candidata con desired=v2 (nuevas conversaciones en v2)
D  Activar y verificar workflow v4 + autenticación
E  Solo entonces flip desired=v4 para conversaciones NUEVAS
F  Smokes
```

Conversaciones existentes conservan su pin (`engine` / `agent_version`); no se reescriben.

---

## A) Preflight + backup + integridad real

```bash
ssh homestead-vps
cat /opt/apps/homestead/DEPLOYED_SHA
docker inspect homestead_web --format '{{.Image}} {{.State.Status}} {{.State.Health.Status}}'
docker image inspect sha256:535037c763c6372b9b120bb4a7c26734d681a550532ed22cff677082f8b231e7 --format '{{.Id}}'

sh /opt/apps/homestead/deploy/vps/backup-before-concierge-n8n.sh
# Imprime: BACKUP_DIR=/opt/backups/concierge-n8n-pre-<stamp>
# También: SQLITE_INTEGRITY ok
```

Comprobación obligatoria antes de seguir:

```bash
BACKUP_DIR=$(cat /opt/backups/concierge-n8n-pre-LATEST.path)
test -f "$BACKUP_DIR/homestead/homestead.sqlite"
test -f "$BACKUP_DIR/manifest.json"
test -f "$BACKUP_DIR/n8n/n8n.dump"
test -f "$BACKUP_DIR/images/previous-runtime.txt"
python3 - <<PY
import json, sqlite3
p="$BACKUP_DIR/homestead/homestead.sqlite"
c=sqlite3.connect(p)
assert c.execute("PRAGMA integrity_check").fetchone()[0]=="ok"
c.close()
m=json.load(open("$BACKUP_DIR/manifest.json"))
assert m.get("integrity")=="ok"
print("BACKUP_INTEGRITY_OK", m.get("sqlite_sha256","")[:16], m.get("counts"))
PY
ls -la "$BACKUP_DIR"
```

Anotar `BACKUP_DIR` en el ticket. Uso: solo DR — **no** restore rutinario sobre datos posteriores.

## B) Preparar configuración y workflow v4 (sin tráfico v4 aún)

### B1) Compose — passthrough obligatorio

En `docker-compose.yml` → servicio `homestead_web` → `environment:`:

```yaml
AI_CONCIERGE_AGENT_VERSION: ${AI_CONCIERGE_AGENT_VERSION:-v2}
N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL: ${N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL:-}
AI_CONCIERGE_TURN_TIMEOUT_MS: ${AI_CONCIERGE_TURN_TIMEOUT_MS:-90000}
```

En `.env` (sin pegar secretos), dejar listo con **desired=v2** para el primer recreate:

```bash
AI_CONCIERGE_AGENT_VERSION=v2
N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL=http://n8n:5678/webhook/homestead-concierge-turn-v4
AI_CONCIERGE_TURN_TIMEOUT_MS=90000
# Mantener
AI_CONCIERGE_ENGINE=n8n
AI_CONCIERGE_N8N_MODE=remote
AI_CONCIERGE_DRY_RUN=false
```

### B2) Workflow v4 — importar inactivo

Archivo: `n8n/homestead-n8n-concierge-agent-turn.json`  
Path: **`homestead-concierge-turn-v4`**.

1. Importar **inactivo**.  
2. Header Auth (credential Homestead Concierge Internal) en Webhook + HTTP `agent_turn`.  
3. URL: `$vars.HOMESTEAD_INTERNAL_BASE` + `/api/internal/concierge/agent_turn`.  
4. Dejar v2 (`CAxj8CqpOL01WC9L`) **activo**.

## C) Desplegar backend compatible (nuevas → v2)

```bash
STAMP=$(TZ=America/Panama date +%Y%m%d-%H%M%S)
docker tag homestead-homestead_web:latest "homestead-homestead_web:pre-booking-coherence-$STAMP"

cd /opt/apps/homestead/deploy/vps
grep -E '^AI_CONCIERGE_AGENT_VERSION=' .env   # debe ser v2

docker tag homestead-homestead_web:candidate-eef0bfb homestead-homestead_web:latest
docker image inspect homestead-homestead_web:latest --format '{{.Id}}'
# Esperado: sha256:535037c763c6372b9b120bb4a7c26734d681a550532ed22cff677082f8b231e7

docker compose --project-name homestead up -d --no-deps --force-recreate homestead_web
echo eef0bfbaa59e31c0e906eb0760e24e29d30392ff > /opt/apps/homestead/DEPLOYED_SHA
```

### Verificar variables **efectivas** (no confiar en `.env` solo)

```bash
docker exec homestead_web sh -c 'echo AGENT_VERSION=${AI_CONCIERGE_AGENT_VERSION:-MISSING}; echo V4_URL_SET=$( [ -n "$N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL" ] && echo yes || echo no ); echo ENGINE=$AI_CONCIERGE_ENGINE; echo TIMEOUT=$AI_CONCIERGE_TURN_TIMEOUT_MS'
# Fase C esperada: AGENT_VERSION=v2 · V4_URL_SET=yes · ENGINE=n8n
docker inspect homestead_web --format '{{.State.Health.Status}}'
```

Si `AGENT_VERSION=MISSING` → Compose no inyectó: corregir `docker-compose.yml` y recreate; **no** continuar a E.

## D) Activar y verificar workflow v4 + auth

Desired sigue en **v2**. Backend ya tiene `agent_turn`.

1. Activar workflow v4 en n8n.  
2. Unauth → **403**. Auth header OK → 200/ack.  
3. `$vars.HOMESTEAD_INTERNAL_BASE=http://homestead_web:3000`.  
4. Preflight: `sh deploy/vps/preflight-concierge-n8n.sh` según corresponda.

## E) Habilitar v4 solo para conversaciones nuevas

```bash
cd /opt/apps/homestead/deploy/vps
# .env → AI_CONCIERGE_AGENT_VERSION=v4
grep -E '^AI_CONCIERGE_AGENT_VERSION=' .env
docker compose --project-name homestead up -d --no-deps --force-recreate homestead_web
docker exec homestead_web sh -c 'echo AGENT_VERSION=${AI_CONCIERGE_AGENT_VERSION:-MISSING}'
# Esperado: AGENT_VERSION=v4
```

- Nuevas → pin `v4` + webhook v4.  
- Existentes → conservan pin (ver `CONVERSATION-TRANSITION.md`).  
- No cambiar versión a mitad de una operación.

## F) Smokes sintéticos (post E; no ejecutados aquí)

| Smoke | Datos | SR/cita | Slot | Limpieza |
|-------|-------|---------|------|----------|
| Nueva booking | `SMOKE-eef0bfb-<stamp>` | sí | puede ocupar — lejano | cancelar cita+solicitud |
| Zona + El Cangrejo/apto 8 | misma conv | no rebook | — | — |
| Cancel cita / deny “no” | smoke | — | libera al cancelar | — |
| Conv antigua `engine=n8n` | turno benigno | no | no | — |

`is_test` **no** impide ocupar horario. No mensajes a clientes reales.

## G) Criterios continuar / revertir

**Continuar** si: health OK; `printenv` refleja desired; smoke nueva 1 cita; conv antigua sin duplicar; v2 WF intacto; Control Push intacto.

**Detener entrada a v4 (nuevas):** `PLAN-ROLLBACK.md` §A — bajar desired a `v2` **sin** desactivar WF/URL v4.

**No** volver a imagen `d104ad6` mientras existan chats pinned v4.
