# Informe — despliegue Homestead Control (2026-10-03)

## Qué quedó desplegado

| Capa | Valor |
|---|---|
| Backend commit | `6cb42085e4e020862da283a9861833ade6c683e9` |
| Incluye lifecycle móvil | `ac8019b` (ancestro) + fix typecheck deploy |
| Imagen Docker | `sha256:3e2ed004ba3396b1c5f7ac3c37927bfaa367d52ce4fc6bd4ba1e8c945e8eed7d` |
| Tag rollback | `homestead-homestead_web:pre-control-20261003-180519` |
| Sitio | `https://homestead.lat` |
| Flags intactos | `CONTENT_DRY_RUN=false`, `CONTENT_PUBLISH_ENABLED=true`, `CONTENT_MODE=ASSISTED`, `HOMESTEAD_CONTROL_ISOLATED` ausente |

**No se desplegaron** cambios locales sucios no relacionados (working tree). Solo árbol Git limpio.

## Backup

| Campo | Valor |
|---|---|
| Ruta | `/opt/backups/homestead-pre-control-20261003-180519` |
| Integridad SQLite | `ok` |
| SHA-256 DB | `5fda3768bd2defa7a250ffb5ea942555e8b165dd5ac53a2ca87ca2a2f3f4cb02` |
| Conteos | requests=6, appointments=2, content_jobs=50 |
| Medios | photos=2, content=247, concierge=1 |
| Restore aislado | `/tmp/hs-restore-test-20261003-180519` — `ok` (no se escribió sobre prod) |

## APK (entrega interna, no Play)

| Campo | Valor |
|---|---|
| Archivo | `app-release.apk` (firma **Android Debug**) |
| versionName / versionCode | `1.1.11` / `13` |
| applicationId | `lat.homestead.control` |
| SHA-256 APK | `AB81C8561C0CC496E45B4C8421E8C0956CC04CE57108082B94918833390CAE79` |
| Cert SHA-256 | `f6fcdc3e0ffb4980be253d9c110fdd2c207c40370ec117f09abef2b4838220c5` |
| API_BASE efectiva | `https://homestead.lat` (presente en `libapp.so`) |
| Banner aislado | ausente (`ENTORNO DE PRUEBA` no embebido) |
| localhost | cadena residual en binario (no `127.0.0.1`; no banner; sin `adb reverse`) |
| Install A06 | `adb install -r` **Success**; misma firma que install previa; datos no borrados por incompatibilidad de firma. Se hizo `pm clear` **solo** para no arrastrar sesión del entorno aislado. |

## Verificación

### Backend producción
- `/api/health` 200, `/api/ready` 200, `degraded=false`
- Login admin API + listados solicitudes/citas/contenido: **PASS** (luego logout)
- Logs 10m sin líneas error nuevas sanitizadas: **PASS**
- Meta publish-live / mensajes reales: **NO EJECUTADO**

### A06 físico producción
- APK instalado apuntando a prod: **PASS**
- Login UI completo + navegación detalle/contenido/agenda: **BLOQUEADO** — USB/`adb` perdió el dispositivo tras el install; reintentos sin `R8YYA17KR3V`
- Diálogo seguridad teclado+cancelar en prod: **NO PROBADO** en prod (PASS en aislado `a06-flutter-dependents-lifecycle`)
- Marca de agua / orden carrusel en piezas existentes vía UI: **NO PROBADO** en prod (código desplegado; PASS aislado previo)

### Aislado (ya documentado, no repetido como PASS de prod)
Lifecycle `route.completed`, cancel/confirm/reject sin pantalla roja: evidencia en `a06-flutter-dependents-lifecycle/`.

## Rollback (código primero; datos intactos)

```bash
# En VPS — NO restaurar SQLite salvo corrupción
docker tag homestead-homestead_web:pre-control-20261003-180519 homestead-homestead_web:latest
cd /opt/apps/homestead/deploy/vps
docker compose --project-name homestead up -d --no-deps --force-recreate homestead_web
# Verificar
curl -sS http://127.0.0.1:3091/api/ready
cat /opt/apps/homestead/DEPLOYED_SHA   # quedará desfasado hasta reescribirlo al SHA anterior si se desea
```

Backup utilizable (solo si hay corrupción de DB, decisión explícita): `/opt/backups/homestead-pre-control-20261003-180519`.

## Pendientes reales
1. Reconectar A06 por USB y completar smoke UI: login, solicitudes, detalle (cancelar diálogo), contenido, clientes, agenda.
2. Publicación Meta con esta versión: **aún no probada**.
3. Firma Play: keystore ausente; esta entrega es debug-signed interna.
4. Pieza `HC-2026-000061` sigue `APPROVED` (no se publicó ni se reprogramó).
5. Columna `content_versions.media_order_json` ausente al arrancar (sí existía en `content_jobs`); se aplicó `ALTER` aditivo post-deploy. Revisar por qué `migrateContentStudio` no corrió en el proceso standalone.
6. A06 desconectado de USB tras `install -r`; falta smoke UI físico contra prod.
