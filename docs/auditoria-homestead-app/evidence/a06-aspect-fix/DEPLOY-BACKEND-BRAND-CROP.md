# Deploy backend brand-crop fix for Homestead Control (HC-2026-000059)

## Problema
El APK 1.1.x sube fotos altas (p.ej. 1200×1600). El backend en VPS solo hace enhance+watermark
**sin recorte 4:5**, deja BRANDED 1200×1600 (ratio 0.75) y Meta responde `image_aspect_unsupported`.

## Cambio a desplegar (ya en working tree local)
- `src/lib/control-intake.ts` — `brandControlJob` usa `brandedSocialSet` (1080×1350) + `validatePublishImage`
- `reprocessControlBrand` — reprocesa ORIGINAL → feed válido e invalida aprobación
- `src/lib/control-service.ts` — `publishImageReady`, bloqueo approve/publish, acción `reprocess_media`
- `src/lib/control-status.ts` — mensajes humanos de aspecto
- Flutter 1.1.1+3 — fases Subiendo/Procesando/Lista/Error, preview final, comparar original

## Incompatibilidad actual (evidencia 2026-10-03)
| Pieza | Valor |
|-------|-------|
| A06 APK instalado (tras prueba) | 1.1.1+3 aislado → `http://127.0.0.1:3000` |
| A06 antes del fallo | 1.1.0+2 → `https://homestead.lat` |
| VPS brandControlJob | enhance+watermark **sin crop** (host `/opt/apps/homestead/src/lib/control-intake.ts`) |
| HC-2026-000059 BRANDED | 1200×1600 |
| last_error | `instagram:image_aspect_unsupported,facebook:image_aspect_unsupported` |
| Meta posts | ninguno (`external_post_id` null, attempt 2 FAILED) |

## Procedimiento (NO ejecutar hasta confirmación)
1. Backup (script existente):
   ```
   # En VPS via deploy-control-vps.sh <SHA>
   # Crea /opt/backups/homestead-pre-control-<STAMP>
   # Taggea imagen docker: homestead-homestead_web:pre-control-<STAMP>
   ```
2. Empaquetar árbol local (sin `.env`, sin `data/`, sin `node_modules`) y subir.
3. Correr `deploy/vps/deploy-control-vps.sh <commit-sha>`
4. Smoke: health + login admin + `brandControlJob` de una foto alta → 1080×1350.
5. En Control: abrir **HC-2026-000059** → **Reprocesar imagen** → verificar Feed 1080×1350 →
   **NO publicar** hasta confirmación del operador.
6. Tras reproceso, pieza queda `AWAITING_APPROVAL` con aprobación invalidada.

## Reversión
```
docker tag homestead-homestead_web:pre-control-<STAMP> homestead-homestead_web:latest
# recrear contenedor desde compose con la imagen previa
# o restaurar sqlite/media desde /opt/backups/homestead-pre-control-<STAMP>
```
Ver pasos exactos en `deploy/vps/deploy-control-vps.sh` (sección restore).

## APK producción
Tras deploy backend, reinstalar APK **producción** (API_BASE=https://homestead.lat) 1.1.1+3
(sin dart-define aislado). Conservar datos del teléfono: `adb install -r` sin clear.

## Nota
No cambiar tokens Meta: el fallo no es de autenticación.
