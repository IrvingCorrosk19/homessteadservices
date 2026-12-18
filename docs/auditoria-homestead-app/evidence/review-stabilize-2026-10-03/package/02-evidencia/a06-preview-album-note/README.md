# Evidencia A06 â€” preview exacta / Ã¡lbum / contexto IA

Fecha: 2026-10-03 America/Panama. Dispositivo: Samsung A06 `R8YYA17KR3V`.

## ClasificaciÃ³n

| Tipo | Significado |
| --- | --- |
| **Prueba fÃ­sica (telÃ©fono)** | APK aislado en A06 + `adb reverse` contra `127.0.0.1:3000`. |
| **API / simulaciÃ³n aislada** | `control:dev` (`HOMESTEAD_CONTROL_ISOLATED`). Graph Meta simulado. |
| **Pendiente Meta real** | No se publicÃ³ en redes ni se contactÃ³ clientes. |

## Entorno verificado

| Ãtem | Valor |
| --- | --- |
| Backend | `npm run control:dev` â†’ `data/control-dev` |
| APK instalado en A06 | `apps/homestead_control_mobile/dist/homestead-control-1.1.3+5-isolated-debug.apk` |
| versionName / versionCode | `1.1.3` / `5` |
| API_BASE | `http://127.0.0.1:3000` (banner `ENTORNO DE PRUEBA`) |
| adb | `reverse tcp:3000 tcp:3000` |

## Causas raÃ­z

1. **Vista previa sin marca**  
   El asset `BRANDED` ya tenÃ­a recorte 1080Ã—1350 + watermark (verificado por hash/archivo). Flutter usaba `BoxFit.cover` y recortaba la esquina SE donde vive la marca.  
   **Fix:** `BoxFit.contain`, PageView con contador, zoom, `Cache-Control: no-store` en media.

2. **Varias fotos â†’ una publicaciÃ³n**  
   En producciÃ³n desplegada (`35080a0`) **no** existÃ­a `publishMode=album` / `ingestControlAlbum` (solo brand-crop). El APK/prod anterior degradaba a piezas separadas o no ofrecÃ­a la modalidad.  
   **Fix (local/aislado):** intake Ã¡lbum â†’ un solo `HC-` `CAROUSEL` con `mediaOrderJson`; publisher IG carrusel / FB `attached_media`; error claro si alguna foto falla (`album_photo_not_ready`).

3. **Nota no orientaba el texto**  
   Se persistÃ­a en `job.description` pero `controlCopyFallback` la ignoraba. Control **no** hace visiÃ³n de las fotos.  
   **Fix:** `controlCopyFromContext(note)`; UI Â«Contexto para la IAÂ»; `regenerate_copy` / `save_copy` / `update_ai_context` invalidan aprobaciÃ³n. Editar contexto ofrece regenerar explÃ­citamente.

## Piezas

| ID | Rol | Estado |
| --- | --- | --- |
| **HC-2026-000015** | Ãlbum 3 fotos **listo para revisiÃ³n** + prueba Meta autorizada posterior | `AWAITING_APPROVAL` Â· assets finales `58,60,62` Â· original `57` |
| HC-2026-000009 | Ãlbum 3 fotos usado para publish **simulado** | `PUBLISHED` Graph sim (`example.invalid/sim`) Â· assets `35,37,39` |

## Evidencia visual (telÃ©fono)

| Archivo | QuÃ© demuestra |
| --- | --- |
| `phone/10-launch.png` | Banner aislado `127.0.0.1:3000` |
| `phone/21-preview-contain.png` / `30-pending-preview-wm.png` | Preview con marca visible + `1 / 3` + asset id |
| `phone/31-pending-slide2.png` / `32-pending-slide3.png` | Carrusel deslizable |
| `phone/33-pending-contexto.png` | Contexto IA + texto generado editable |
| `phone/34-pending-compare.png` | Comparar original vs final (ids distintos) |
| `media/original-34.jpg` vs `media/final-*-asset-*.jpg` | Archivos distintos; finales con marca |
| `media-pending/*` | Hashes de la pieza pendiente HC-000015 |
| `09-asset-correspondence.json` | Correspondencia approveâ†’publisher sim |

## QuÃ© falta desplegar

| Componente | Estado |
| --- | --- |
| Backend local aislado | Corregido y activo en este PC |
| Backend VPS `homestead.lat` | **Pendiente** commit/push + deploy (incluye Ã¡lbum, copy-from-context, actions, watermark sRGB, media no-store) |
| APK producciÃ³n (`API_BASE=https://homestead.lat`) | **Pendiente** build/firma e instalaciÃ³n; A06 hoy tiene APK **aislado** |
| Meta real IG/FB | **Pendiente autorizaciÃ³n**; el texto ejemplo Â«Instalamos esta cerraduraâ€¦Â» dispara claim `fake_job_photo` en prod (bloquea live; en aislado se omite el bloqueo) |

## No ejecutado

- PublicaciÃ³n real a Instagram/Facebook  
- Mensajes a clientes  
- Restaurar APK prod en el telÃ©fono (sigue APK aislado 1.1.3+5 para inspecciÃ³n de HC-000015)

