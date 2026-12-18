# Homestead Control â€” estabilizaciÃ³n (A06 aislado)

Fecha: 2026-10-03 America/Panama. Dispositivo: `R8YYA17KR3V` (SM-A065M).

## Comprobado primero (sin asumir)

| Problema reportado | Estado real en A06 aislado (APK â‰¥ 1.1.3+5) | Evidencia |
| --- | --- | --- |
| Vista previa â‰  publicada (sin marca) | **Corregido y verificado** â€” preview `BoxFit.contain`, marca visible, `1/3`, asset final | `phone/01-preview-watermark.png`, `05-preview-after-stabilize.png` |
| Varias fotos â†’ una publicaciÃ³n | **Corregido y verificado** â€” `HC-2026-000015` `CAROUSEL` / `publishMode=album`, 3 assets | `01-hc015-status.json` |
| Contexto para la IA | **Corregido y verificado** â€” campo + texto generado desde contexto; sin visiÃ³n de fotos | `phone/03-contexto-ia.png` |

Pieza de revisiÃ³n (sin publicar): **`HC-2026-000015`**.

## Correcciones de fricciÃ³n (esta pasada)

| Observado | Cambio | Prueba |
| --- | --- | --- |
| Mensaje de Ã©xito decÃ­a Â«abre cada piezaÂ» tambiÃ©n en Ã¡lbum | Mensaje distinto Ã¡lbum vs separado; no asume Ã©xito si el Ã¡lbum no es 1 pieza | CÃ³digo + rebuild 1.1.4+6 |
| Refresh en detalle saltaba siempre a foto 1 | Conserva Ã­ndice del carrusel si los assets siguen | CÃ³digo |
| Doble toque en Â«Subir y generarÂ» | Guard `_busy` al inicio de `_upload` | CÃ³digo |
| Timeout en acciÃ³n no aclaraba Â«no reintentar a ciegasÂ» | Snackbar explÃ­cito en timeout de detalle | CÃ³digo |
| Volver de segundo plano sin revalidar sesiÃ³n/red | `ShellScreen` + `resumeFromBackground()` | CÃ³digo |

## Gap APK â†” backend desplegado

| Capacidad | APK aislado local | Backend `homestead.lat` (`35080a0`) |
| --- | --- | --- |
| Marca 1080Ã—1350 | SÃ­ (con backend aislado) | SÃ­ (brand-crop desplegado) |
| `publishMode=album` / carrusel | SÃ­ contra `control:dev` | **No** en prod â€” intake/prod sin Ã¡lbum; APK Ã¡lbum contra prod degradarÃ­a a pieza(s) separadas |
| Contexto IA â†’ copy | SÃ­ contra aislado | **Pendiente deploy** del wiring `controlCopyFromContext` |
| Actions `regenerate_copy` / `save_copy` | SÃ­ aislado | **Pendiente deploy** |

**ConclusiÃ³n:** no usar APK con Ã¡lbum/contexto nuevo contra `homestead.lat` hasta desplegar el backend WIP. El A06 de prueba usa `http://127.0.0.1:3000` + `adb reverse`.

## APK instalado en esta etapa

- `apps/homestead_control_mobile/dist/homestead-control-1.1.4+6-isolated-debug.apk`
- `versionName=1.1.4` / `versionCode=6`
- `API_BASE=http://127.0.0.1:3000`

## No ejecutado

- PublicaciÃ³n Meta real / mensajes a clientes
- Deploy VPS
- APK producciÃ³n

## Pendiente (no bloquea lo comprobado)

- Desplegar backend Ã¡lbum + contexto IA a VPS
- APK prod firmado apuntando a `https://homestead.lat`
- Completar/validar branding launcher (iconos generados en WIP; no es el foco de esta estabilizaciÃ³n)
- Agenda: mejora de calendario en WIP sobre pestaÃ±a existente; no era el fallo P0 de esta pasada

