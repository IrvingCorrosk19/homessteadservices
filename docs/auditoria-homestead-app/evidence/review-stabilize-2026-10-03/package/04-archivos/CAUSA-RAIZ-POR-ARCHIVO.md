# Archivos modificados — causa raíz

Clasificación: **CONFIRMED** = estabilización P0/fricción verificada en A06. **UNCONFIRMED** = WIP concurrente no validado en este pase.

## CONFIRMED

| Archivo | Causa raíz | Fix (resumen) |
| --- | --- | --- |
| `content_detail_screen.dart` | `BoxFit.cover` recortaba watermark; sin índice/carrusel estable; timeout ambiguo; contexto poco usable | `contain`, PageView+índice, snackbar timeout, UI contexto |
| `content_create_screen.dart` | Mensaje éxito incorrecto para álbum; doble submit | Copy condicional; `_busy` temprano |
| `shell_screen.dart` | Resume sin revalidar | Hook lifecycle |
| `session_controller.dart` | Sesión/red stale tras background | `resumeFromBackground` |
| `api_client.dart` / `models.dart` | Cliente sin contratos álbum/contexto/actions | Endpoints y modelos |
| `config.dart` / `pubspec.yaml` | Trazabilidad entorno/versión | Banner aislado; `1.1.4+6` |
| `content-images.ts` | Watermark/color space inconsistente en brand | Ajustes brand/crop sRGB |
| `content-publish.ts` | Sin path de publicación álbum/carrusel | IG carousel / FB attached_media |
| `content-multi-photo.ts` *(nuevo)* | Falta helper multi-foto ordenado | Orden y ensamblado álbum |
| `content-types.ts` | Sin tipos publishMode album | Extensión de tipos |
| `control-intake.ts` | Intake no creaba un solo job álbum | `ingestControlAlbum` / publishMode |
| `control-service.ts` | Nota no alimentaba copy; approval no invalidaba | `controlCopyFromContext` + actions |
| `content-photo-batch.ts` | Alineación menor con multi-foto | Ajuste puntual |
| `intake/route.ts` | API sin modalidad álbum | Pasa publishMode |
| `media/route.ts` | Preview cacheada desactualizada | `Cache-Control: no-store` |
| `jobs/.../action/route.ts` | Faltaban actions de copy/contexto | regenerate/save/update |
| `jobs/.../media/route.ts` *(nuevo)* | Servir media de job para revisión | Ruta media por publicId |

## UNCONFIRMED (WIP)

| Archivo / área | Notas |
| --- | --- |
| `login_screen.dart`, `home_screen.dart`, `main.dart`, brand header widget | Identidad visual — no es P0 de este pase |
| Iconos/splash Android + `generate-control-android-icons.mjs` | Generación de iconos falló (`extract_area`) en un intento |
| `appointments_screen.dart`, `panama_time.dart`, `request_detail_screen.dart`, seed agenda | Agenda — WIP; assign técnico falló por quoting |
| `13-HOMESTEAD-CONTROL-FLUTTER-ANDROID.md` | Doc auditoría en paralelo |
