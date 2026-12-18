# PLAN-ROLLBACK — candidato `eef0bfb` / v4

Principio: **conservar solicitudes, citas y datos nuevos**. No restaurar SQLite pre-deploy sobre actividad posterior. No flippear `agent_version` a mitad de una operación.

Evidencia: `verify-rollback-agent-version.json`, `verify-agent-version-pin.json`, `CONVERSATION-TRANSITION.md`.

---

## A) Detener entrada de conversaciones NUEVAS a v4

**Objetivo:** las nuevas pinnean v2 (o no v4); las ya pinned v4 siguen atendibles.

```bash
cd /opt/apps/homestead/deploy/vps
# .env: AI_CONCIERGE_AGENT_VERSION=v2
# NO retirar N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL
# NO desactivar el workflow v4 en n8n
grep -E '^AI_CONCIERGE_AGENT_VERSION=|^N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL=' .env
docker compose --project-name homestead up -d --no-deps --force-recreate homestead_web
docker exec homestead_web sh -c 'echo AGENT_VERSION=${AI_CONCIERGE_AGENT_VERSION:-MISSING}; echo V4_URL_SET=$( [ -n "$N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL" ] && echo yes || echo no )'
# Esperado: AGENT_VERSION=v2 · V4_URL_SET=yes
```

| Mantener mientras existan chats v4 | |
|------------------------------------|--|
| Imagen con `agent_turn` (candidata / post-eef0bfb) | obligatorio |
| `N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL` | **no retirar** |
| Workflow n8n `homestead-concierge-turn-v4` | **dejar activo** |

**Prohibido en este rollback:** desactivar v4, vaciar la URL v4, recreate a `d104ad6`.

---

## B) Si el servicio v4 falla (WF / agent_turn / auth)

Mientras haya conversaciones pinned `v4`, la recuperación debe dejar un **handler v4 operativo** — no “atención manual” como procedimiento implementado.

### B1) Recuperación concreta (orden)

1. **Logs:** `docker logs homestead_web --since 30m` (errores `agent_turn` / n8n) + ejecuciones del WF v4 en n8n.  
2. **Auth interna:** re-probar webhook v4 unauth→403 / auth→200; credential Header Auth; `$vars.HOMESTEAD_INTERNAL_BASE=http://homestead_web:3000`.  
3. **Backend:** si `agent_turn` 5xx, recreate **misma** imagen candidata (`535037c7…`) con env intacto (URL v4 + desired según fase).  
4. **Workflow:** re-import/re-bind credential del WF v4 si el nodo HTTP está roto; path debe seguir siendo `homestead-concierge-turn-v4`.  
5. **Entrada nueva:** aplicar §A (`desired=v2`) para no pinnear más v4 mientras se repara.  
6. **Chats v4 existentes:** reintentar un turno benigno tras B1–B4; deben seguir yendo al WF v4.

### B2) Qué no hacer

| Acción | Motivo |
|--------|--------|
| Volver a `d104ad6` / `81f7069b…` | Esa imagen **no** tiene `agent_turn` → chats v4 sin handler |
| Desactivar WF v4 o quitar URL v4 “para calmar” | Rompe chats ya pinned v4 |
| Restaurar SQLite del backup pre-deploy | Pierde solicitudes/citas posteriores |
| Presentar handoff humano como runbook automático | No está implementado como mecanismo de recuperación |

Si tras B1–B4 el path v4 sigue muerto y hay pines v4: **mantener imagen+URL+WF** e investigar; la mitigación de tráfico nuevo es solo §A. No hay flip de `agent_version` en masa.

---

## C) Revertir imagen de código (solo si no hay dependencia v4)

Solo cuando **no** existan conversaciones pinned `v4` (o se haya aceptado explícitamente dejarlas sin handler — fuera de este plan).

```bash
docker tag homestead-homestead_web:pre-booking-coherence-<STAMP> homestead-homestead_web:latest
cd /opt/apps/homestead/deploy/vps
docker compose --project-name homestead up -d --no-deps --force-recreate homestead_web
# DEPLOYED_SHA solo si corresponde al pre
```

| Clase | Tras rollback a `d104ad6` |
|-------|---------------------------|
| legacy / v2 | atendibles si v2 sigue activo |
| **pinned v4** | **sin handler** — por eso §C está vetado mientras existan |

---

## D) Engine legacy (opcional, distinto de agent_version)

```bash
CONFIRM=YES sh /opt/apps/homestead/deploy/vps/rollback-concierge-n8n-engine.sh
# NEW → legacy; pinned n8n se mantienen; NO tocar SQLite
```

No sustituye a §A/B para chats v4: esos pines siguen necesitando URL+WF+imagen con `agent_turn` si `engine=n8n` + `agent_version=v4`.

---

## Prohibido (resumen)

- Restore SQLite/n8n dump sobre datos nuevos  
- Flip de `agent_version` mid-turn  
- Apagar v4 al “detener nuevas”  
- Volver a `d104ad6` con chats v4 vivos  
