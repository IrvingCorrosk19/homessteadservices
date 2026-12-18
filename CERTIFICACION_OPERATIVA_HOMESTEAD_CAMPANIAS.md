# Certificación operativa — Homestead Content Studio y motor de campañas

**Fecha de evidencia:** 22 de septiembre de 2026, 05:39–05:50 America/Panama  
**Entorno:** `homestead_web` en VPS (`https://homestead.lat`, loopback `127.0.0.1:3091`)  
**n8n:** `https://n8n.autonomousflow.lat` (n8n 2.3.6)  
**Modo de publicación durante todas las pruebas:** simulación global (`CONTENT_DRY_RUN=true`, `CONTENT_MODE=ASSISTED`). `live_once` se forzó a 0. **No se publicó nada en Facebook ni Instagram.** No se llamó a Graph.

Leyenda de prueba:

| Tipo | Significado |
| --- | --- |
| Ejecución real desplegada | HTTP, SQLite, Telegram API o n8n en el VPS |
| Comportamiento local | `node scripts/test-campaign-engine.mjs` (base aislada) |
| Estática de código | Búsqueda o aserción sobre el fuente |
| Respuesta externa simulada | Publicador en dry-run (escribe `SIMULATED`, no Graph) |
| Integración externa pendiente | Meta, créditos OpenAI de imagen, WhatsApp inbound, aprobación humana |

Los informes `AUDITORIA_CONTENIDO_HOMESTEAD_N8N.md` (Facebook “no implementado”, `image_url` ausente) y `MOTOR_CAMPANIAS_HOMESTEAD_IMPLEMENTACION.md` (deploy pendiente) **quedaron desactualizados** respecto al código y al VPS. Esta certificación sustituye esas afirmaciones.

---

## Respuesta

**¿Solo falta conectar Facebook e Instagram?**  
**NO.**

Ya está implementado, desplegado y verificado el recorrido de campaña en simulación. Siguen pendientes, con precisión:

1. **Aprobación humana en Telegram** de la campaña piloto `CM-2026-000002` (el sistema ya envió resumen, fotos y botones; no se inyectó un callback como si fuera tu aprobación).
2. **Cuentas Meta** (`META_PAGE_ACCESS_TOKEN`, `FACEBOOK_PAGE_ID`, `INSTAGRAM_ACCOUNT_ID`) vacías en el contenedor. Graph no se consultó.
3. **Imagen generada por OpenAI:** el piloto usa composición sobre `locksmith.webp` con presupuesto `maxGeneration=0`. Hay `OPENAI_API_KEY=SET`, pero esta pasada **no gastó** llamadas de imagen; un job previo (`HC-2026-000018`) falló por créditos. La generación AI de piezas nuevas no está validada en vivo.
4. **Datos comerciales aún no confirmados** en la ficha: precios, garantías, testimonios autorizados, barrios exactos (hoy se usa la zona del sitio; si falta env, el texto habla de Panamá marcado pendiente).
5. **Reels:** solo hay guion (`SCRIPT_READY`). No hay video generado ni publicable. Fase posterior.
6. **Carrusel:** el publicador único acepta una foto JPEG. No está terminado.
7. **Conversaciones de WhatsApp:** Homestead no recibe el hilo. Un clic a `wa.me/50766616580` no es conversación ni solicitud.
8. **Enlace del perfil de Instagram** hacia homestead.lat: no verificado (el caption de feed no es clicable).

---

## Versión desplegada

| Campo | Valor |
| --- | --- |
| Contenedor | `homestead_web` healthy |
| Imagen | `sha256:cee2b2d5cdb52abaa7ca6f484c34aba20379644241576b2fdd2c0d5a5b5046d0` |
| Creado | 2026-09-22T10:49:19Z |
| Next.js | 16.3.1 |
| Health | `http://127.0.0.1:3091/api/health` 200, `https://homestead.lat/api/health` 200 |
| Flags | `CONTENT_DRY_RUN=true`, `CONTENT_MODE=ASSISTED`, `CONTENT_PUBLISH_ENABLED=true`, `CONTENT_TIMEZONE=America/Panama` |
| Meta | `META_PAGE_ACCESS_TOKEN=EMPTY`, `FACEBOOK_PAGE_ID=EMPTY`, `INSTAGRAM_ACCOUNT_ID=EMPTY` |
| SQLite | `/opt/apps/homestead/data/homestead.sqlite` integrity ok; 2 citas de negocio conservadas |

### Recuperación (preserva datos recientes)

1. Copias consistentes tomadas con la API `backup` de SQLite **antes** de mutar:
   - `/opt/backups/homestead-pre-content-meta-20260922-103922/` (3 solicitudes / 2 citas; usado para recuperar un overwrite accidental del tar)
   - `/opt/backups/homestead-pre-content-meta-20260922-104816/` (5 solicitudes / 2 citas / 13 jobs; último deploy)
2. Procedimiento: `docker stop homestead_web` → copiar el `.sqlite` del backup sobre `/opt/apps/homestead/data/homestead.sqlite` → borrar `-wal`/`-shm` → `chown 1001:1001` y `chmod 664` → `docker start homestead_web`.
3. El extract del tar **ya no pisa** `data/` ni `deploy/vps/.env` (`deploy/vps/deploy-content-meta.sh`).

Incidente de esta tarea: el primer extract (05:39) incluyó un SQLite local y dejó el archivo de producción ilegible. Se restauró el backup 103922 (integrity ok, 3 solicitudes, 2 citas) y se corrigieron permisos (`uid 1001`). El segundo deploy (05:49) conservó la base viva.

---

## Workflows n8n (identidades conservadas, sin duplicar)

No se crearon flujos, webhooks ni crons nuevos. Inspección Postgres 22-sep-2026 05:49:

| Nombre | ID | Activo | Rol |
| --- | --- | --- | --- |
| HOMESTEAD — Content Scheduler | `nGiCm9Yt3PzPzDP9` | sí | cada 10 min → `scheduler-tick` |
| HOMESTEAD — Content Studio | `x9PZMUr4NNvvlv8i` | sí | webhook Telegram |
| HOMESTEAD — Marketing Analytics Collector | `ZiQfUIPtEq3RsqVW` | sí | cada 12 h |
| HOMESTEAD — Weekly Marketing Report | `aSGBqm6D5SjSsYGL` | sí | semanal |
| HOMESTEAD — Nueva solicitud → Telegram | `i4t4Bw8JTQB8A2KE` | sí | avisos de solicitudes |

Scheduler live: nodos `Normalizar respuesta` (`homesteadOk`) y `Avisar fallo Homestead` **presentes**. Ejecuciones recientes `success` (p. ej. 05:40:33-05). Tick Homestead post-canary: HTTP 200, `ok: true`, 0 publicaciones (la piloto no está `SCHEDULED`).

Formulario y chatbot: `/contact` 200; `POST /api/concierge/chat` responde 400 a cuerpo vacío (endpoint vivo, no caído).

---

## Campañas en SQLite

| ID | Estado | is_test | Uso |
| --- | --- | --- | --- |
| `CM-2026-000001` | CANCELLED | 1 | Canario de las 13 pruebas. No entra en métricas comerciales. |
| `CM-2026-000002` | AWAITING_APPROVAL | 0 | Piloto operativo para revisión humana. 5 fotos + guion reel. **No auto-aprobada.** |

Calendario del canario (America/Panama, ventana 18:00–20:00, ≥36 h, lun–sáb; pedido de 7 días **estirado a 9**):

- CP-2026-000001 · 2026-09-22 18:14
- CP-2026-000002 · 2026-09-24 18:14
- CP-2026-000003 · 2026-09-26 18:14
- CP-2026-000004 · 2026-09-28 18:14
- CP-2026-000005 · 2026-09-30 18:14

Piloto `CM-2026-000002` piezas: `CP-2026-000007`…`000011` (AWAITING_APPROVAL v1) y `CP-2026-000012` (`SCRIPT_READY`, no publicable como video).

Telegram: `create-review` notificó a **2** chats de operadores con permiso de contenido. Eso **no** es aprobación humana.

---

## Cambios completados en esta tarea

- Ruta interna `/api/internal/content/campaign-ops` (solo con dry-run; rechaza `source=live` / `liveOnce`).
- `publishJob` bloquea campañas `PAUSED`/`CANCELLED` y versiones desactualizadas (`campaign_paused`); reintento en simulación no duplica filas (`already_simulated`).
- Solicitudes `is_test=1` **ya no encolan** n8n/outbox (además de no despachar correo).
- Extract de deploy excluye `data/` y `.env`; `.dockerignore` excluye `data/`.
- Canario VPS `deploy/vps/canary-campaign-engine.py`.

---

## Matriz de requisitos

| Requisito | Implementado | Desplegado | Prueba ejecutada | Resultado | Evidencia o bloqueo |
| --- | --- | --- | --- | --- | --- |
| Ficha comercial con datos confirmados / pendientes | Sí | Sí | Estática + comportamiento local | Pass | `campaign-brand.ts`; no inventa precios/garantías/24/7 |
| Crear campaña por servicio y objetivo | Sí | Sí | Ejecución real desplegada | Pass | `CM-2026-000001` y `CM-2026-000002` persistidas |
| Calendario America/Panama y límites 1/día + 36 h | Sí | Sí | Ejecución real desplegada | Pass | 5 slots 18:14 EST, 9 días, nota de límite |
| Generar imágenes y textos comerciales | Sí (composición; AI con presupuesto 0) | Sí | Ejecución real desplegada | Pass con límite | JPEG 59139 bytes; `maxGeneration=0`; OpenAI imagen **no gastada** |
| Identidad visual y contacto | Sí | Sí | Estática + JPEG servido | Pass | Overlay ilustrativo; WA oficial 50766616580 en destinos |
| Vistas previas y controles Telegram | Sí | Sí | Ejecución real (envío) + estática | Pass parcial | Bundle enviado a 2 operadores; botones en código. **Falta tu tap.** Los 3 `TelegramApiFailed` del canario fueron al chat sintético `campaign-canary`, no a operadores |
| Aprobación individual y conjunta por versión exacta | Sí | Sí | Ejecución real desplegada | Pass (programática) | Manifest 5× v1; no se presenta como aprobación humana |
| Invalidar aprobación al editar | Sí | Sí | Ejecución real desplegada | Pass | Pieza 0 v2, `approvedVersion` 1, status `AWAITING_APPROVAL` |
| Programar en hora correcta | Sí | Sí | Ejecución real desplegada | Pass | Tras aprobar, jobs `SCHEDULED`; horas 18:14 Panama |
| Pausa y cancelación impiden publicaciones posteriores | Sí | Sí | Ejecución real desplegada | Pass | `paused_first_cause campaign_paused`; cancel conservó fila |
| Publicador único IG + FB | Sí | Sí | Respuesta externa simulada en VPS | Pass | Un `publishJob`; resultados `instagram` y `facebook` separados |
| URL HTTPS firmada | Sí | Sí | Ejecución real desplegada | Pass | `https://homestead.lat/api/content/media` 200 JPEG |
| Rechazo firma inválida / caducada | Sí | Sí | Ejecución real desplegada | Pass | 401 y 410 |
| Resultados independientes por plataforma | Sí | Sí | Ejecución real SQLite | Pass | `('facebook','SIMULATED',1), ('instagram','SIMULATED',1)` |
| Reintentos y concurrencia sin duplicados | Sí | Sí | Ejecución real desplegada | Pass | 2.º intento `already`/`already`; concurrente `locked_seen True` |
| Separación simulación vs real | Sí | Sí | Ejecución real + flags | Pass | `dryRun true`; 0 Graph; `live_once=0` |
| Referencia de campaña en enlaces y solicitudes | Sí | Sí | Ejecución real desplegada | Pass | Clic 302 con `utm_campaign` y `hs_ref`; form `('CM-2026-000001','CP-2026-000003',1)` |
| Solicitud orgánica sin UTM sigue funcionando | Sí | Sí | Ejecución real desplegada | Pass | plumbing `('', 1, 'plumbing')` |
| Seguimiento / reporte sin ceros inventados | Sí | Sí | Ejecución real desplegada | Pass | Meta reach `available: false`; ROI “faltan costos”; pruebas excluidas (`requests_live 0`, `with_tests 1`) |
| Límites de generación y consumo | Sí | Sí | Comportamiento local + canario | Pass | Presupuesto 0; regen AI bloqueada |
| n8n solo dispara, HTTP/`ok:false` visible | Sí | Sí (ya estaba) | Ejecución n8n + código | Pass | `homesteadOk` + alerta; scheduler `success` |
| Formularios / chatbot / avisos | Sí | Sí | Ejecución real | Pass con hallazgo corregido | Contact 200. El canario `is_test` **sí avisó** n8n a las 05:46 (outbox). Corregido y redesplegado: nueva form test `outbox_for_request 0`, delta n8n 0 |
| Meta conectada | No | No | Inspección SET/EMPTY + meta-status | Pendiente | `tokenConfigured: false`, page/ig `null`. Sin Graph |
| Primera publicación real de una pieza | Preparado en código | Dry-run global on | No ejecutada (bloqueada a propósito) | Pendiente Meta + tu aprobación | `live_once` solo con `source=live`; no se usó |
| Reels publicables | Guion solamente | Sí el modelo | Estática + SQLite | Fase posterior | `CP-2026-000012` `SCRIPT_READY` |

---

## Evidencia de las 13 pruebas (canario VPS, 22-sep-2026 ~05:45-05)

Script: `/tmp/canary-campaign-engine.py` sobre `http://127.0.0.1:3091` y `https://homestead.lat`.

1. Creación y persistencia — `create_http 200` `CM-2026-000001` 5 piezas.  
2. Generación y preview — JPEG firmado 59139 bytes.  
3. Telegram — piloto `CM-2026-000002` `notified 2`. Controles reales pendientes de tu tap.  
4. Aprobación de versiones — manifest 5× v1 (API canario, **no humana**).  
5. Edición invalida — v2 vs approved v1.  
6. Hora Panama — `panama_windows_ok True`.  
7. Simulación IG/FB — outcomes `simulated` + `simulated`; dry-run.  
8. Reintento/concurrencia — already + locked.  
9. Pausa/cancel — `campaign_paused`; fila CANCELLED conservada.  
10. HTTPS fuera del contenedor — 200 JPEG.  
11. Firma mala / caducada — 401 / 410.  
12. Solicitud de prueba conserva origen — `attributed_request ('CM-2026-000001', 'CP-2026-000003', 1)`.  
13. Reporte excluye pruebas — `requests_live 0`, Meta no disponible (no es cero).

Prueba extra post-fix (05:49): formulario `hs_test=1` no crea outbox ni ejecución n8n nueva.

---

## Bloqueos externos

| Dónde introducirlo (no lo envíes por chat) | Clave |
| --- | --- |
| `/opt/apps/homestead/deploy/vps/.env` (solo servidor) | `META_PAGE_ACCESS_TOKEN` |
| mismo archivo | `FACEBOOK_PAGE_ID` |
| mismo archivo | `INSTAGRAM_ACCOUNT_ID` |
| opcional, mismo archivo | `CONTENT_MEDIA_SIGNING_SECRET` (si vacío, usa el secreto interno de Homestead) |

Después: recrear `homestead_web` con compose **sin** poner `CONTENT_DRY_RUN=false`. Inspección de solo lectura: `POST /api/internal/content/meta-status` (secret + timestamp internos).

**Primera pieza real, sin vaciar la cola:** dejar dry-run global en `true`. Aprobar la pieza. En Telegram, **PUBLICAR EN VIVO ESTA PIEZA** (`live_once` + `source=live`) de ese folio. No uses el scheduler para un desagüe live. Emergencia: `/pausa` o `CONTENT_PUBLISH_ENABLED=false`.

OpenAI: autorizar presupuesto de generación > 0 en la campaña si quieres imagen AI; hoy el piloto no lo usa.

---

## Paso exacto que te corresponde ahora (uno)

En Telegram, en el bot de Content Studio, abre el mensaje de **`CM-2026-000002`** (resumen + 5 fotos + teclado).

**Pulsa `APROBAR CAMPAÑA`** solo si el texto y las fotos te parecen correctos.

Eso deja las 5 piezas programadas **en simulación**. No publica en Meta. No pulses botones de publicar en vivo.

Si el mensaje no llegó, escribe exactamente:  
`Prepara una campaña de cerrajería digital para siete días. Quiero solicitudes de instalación.`  
El motor reutilizará `CM-2026-000002` si sigue abierta.

Los avisos de solicitud de prueba de las ~05:46 (antes del fix de outbox) puedes ignorarlos; están marcados `is_test=1` y no cuentan en el reporte comercial.
