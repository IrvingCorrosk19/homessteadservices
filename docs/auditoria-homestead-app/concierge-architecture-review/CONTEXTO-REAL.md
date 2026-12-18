# CONTEXTO REAL — Homestead AI Concierge

**Fecha del paquete:** 2026-10-17 (America/Panama, captura ~15:50–16:00 local / ~20:45 UTC para caso 141)  
**Modo:** solo lectura. Sin cambios de código, sin despliegues, sin reenvío de notificaciones.  
**Convención:** *Comprobado* = evidenciado en repo/VPS/DB. *Hipótesis* = inferencia no cerrada.

---

## 1. Repositorio, rama, SHA y cambios locales

| Campo | Valor | Evidencia |
|-------|--------|-----------|
| Repo local | `C:\Proyectos\HOMESTEAD SERVICES` | workspace |
| Rama | `feat/concierge-n8n-renewal` | `git branch --show-current` |
| HEAD local | `da16411fdba9a6fef9eaa0b2dd3f550f31f18ede` | `git rev-parse HEAD` |
| Último commit | `da16411 Fix Concierge phone-loop: converse on new facts before contact gates.` | `git log -1` |
| Working tree | **Sucio** — muchos M/?? (móvil Control, scripts VPS, docs, n8n JSON, concierge libs, etc.) | `git status -sb` |
| Next.js (package) | `16.3.1` | `package.json` dependencies.next |

**Comprobado:** el árbol local **no** es un checkout limpio del SHA HEAD; el diagnóstico de código usa archivos del working tree + SHA de referencia.

---

## 2. SHA / artefacto efectivamente desplegado

| Campo | Valor | Evidencia |
|-------|--------|-----------|
| Contenedor | `homestead_web` | `docker ps` / `docker inspect` |
| Imagen | `homestead-homestead_web` | inspect |
| Created | `2026-10-17T07:48:10.660Z` | `docker inspect … Created` |
| Git SHA en imagen | **No encontrado** en env inspeccionado | printenv no expone `GIT_SHA` / `COMMIT` |
| Montaje datos | host `/opt/apps/homestead/data` → `/app/data` | docker mounts |
| SQLite prod | `/opt/apps/homestead/data/homestead.sqlite` (~2.1 MB al inspeccionar) | host + container ls |

**Hipótesis:** la imagen de las ~07:48Z incluye (o está cerca de) el fix de phone-loop (`da16411` o commit previo de la misma línea). **No se pudo cerrar** el mapeo imagen↔SHA sin etiqueta de build.

**Comprobado (temporal):** el primer “hola” del caso 141 (`2026-10-17T06:57:18Z`) es **anterior** a `Created` de la imagen actual (`07:48:10Z`). El segundo bloque de mensajes (`20:44Z`) corre sobre la imagen actual.

---

## 3. Versiones backend y n8n

| Componente | Producción (VPS) | Aislado / local (referencia) |
|------------|------------------|------------------------------|
| Backend web | Next en contenedor `homestead_web`, NODE_ENV=`production` | Next `16.3.1` en repo |
| n8n | `2.3.6` (`n8nio/n8n:2.3.6`, healthy) | Histórico de trabajo aislado: `1.72.1` en host/lab (ver evidencia previa; **no revalidado en este paquete**) |
| Postgres n8n | `postgres:15-alpine` (`n8n_postgres`) | — |

---

## 4. Workflow activo

| Campo | Valor |
|-------|--------|
| Nombre | `HOMESTEAD — Concierge Turn Coordinator (prod v2)` |
| ID | `CAxj8CqpOL01WC9L` |
| active | `true` |
| updatedAt | `2026-10-17 02:29:15.505-05` |
| Webhook path | `homestead-concierge-turn` (POST) |
| Nodos | 53 (export sanitizado) |

Export: `workflows/prod-active-CAxj8CqpOL01WC9L-sanitized.json`  
JSON de repo: `workflows/repo-homestead-n8n-concierge-turn.prod.json`

---

## 5. Configuración efectiva del Concierge (sin secretos)

Leída de `homestead_web` printenv / presencia:

| Variable | Valor efectivo |
|----------|----------------|
| `AI_CONCIERGE_ENGINE` | `n8n` |
| `AI_CONCIERGE_N8N_MODE` | `remote` |
| `AI_CONCIERGE_DRY_RUN` | `false` |
| `AI_CONCIERGE_ENABLED` | `true` |
| `AI_CONCIERGE_CREATE_LEADS` | `true` |
| `AI_CONCIERGE_TURN_TIMEOUT_MS` | `45000` |
| `OPENAI_TEXT_MODEL` | `gpt-4o` |
| `OPENAI_CONCIERGE_MODEL` | *(vacío → fallback a TEXT_MODEL / default `gpt-4o` en código)* |
| `NODE_ENV` | `production` |
| `HOMESTEAD_CONTROL_ISOLATED` | *(no listado / no true)* |
| `N8N_CONCIERGE_TURN_WEBHOOK_URL` | **SET** (URL no expuesta aquí) |
| `CONCIERGE_INTERNAL_SECRET` | **SET** |
| `OPENAI_API_KEY` | **SET** |

Defaults de código (`src/lib/concierge-flags.ts`): engine default `legacy`, n8n mode default `local`, dry-run default `true` si la var no existe. En prod las vars sobrescriben esos defaults.

Marcadores de conocimiento en código: `CONCIERGE_PROMPT_VERSION = hs-concierge-v3.3-n8n`, `CONCIERGE_BUILD_MARKER = v3.3-n8n`.

---

## 6. Diferencias aislado vs producción

| Dimensión | Aislado (diseño / lab) | Producción (comprobado) |
|-----------|------------------------|-------------------------|
| Engine | a menudo `n8n` + `local`, o `legacy` | `n8n` + `remote` |
| Dry-run | suele `true` → no crea HS reales / `dryLead` | `false` → HS-2026-000141 real, outbox DELIVERED |
| n8n | instancia local / puerto lab; a veces corrupta | n8n compartido VPS `2.3.6` |
| Webhook | opcional (local coordinator in-process) | obligatorio; fallo → respuesta fallback, sin fallback silencioso a local |
| Datos | DB/test dirs | SQLite montado en `/app/data` |
| Rate limits | relajados si `HOMESTEAD_CONTROL_ISOLATED` / e2e | 40 msgs/IP/10min; 24 msgs/conversación/10min |
| Cookie | `secure` solo en production | `secure=true` |

---

## 7. Contenedores observados (recorte)

```
homestead_web   homestead-homestead_web   Up … (healthy)
n8n_n8n         n8nio/n8n:2.3.6           Up … (healthy)
n8n_postgres    postgres:15-alpine        Up … (healthy)
```

**Compartido con otros proyectos:** n8n + Postgres viven fuera del compose “solo Homestead” (nombres `n8n_*`); el webhook se alcanza por red Docker privada (`http://n8n:5678/...` en ejemplos de deploy). Control Push / Content Studio usan el mismo patrón de red/outbox (ver ARQUITECTURA.md).
