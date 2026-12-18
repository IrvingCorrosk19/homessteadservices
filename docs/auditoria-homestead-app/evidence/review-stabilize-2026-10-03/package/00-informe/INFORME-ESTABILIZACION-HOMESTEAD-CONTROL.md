# Homestead Control — Informe de estabilización (revisión externa)

**Fecha:** 2026-10-03 (America/Panama)  
**Alcance:** mejora y estabilización de lo existente. **No** se añadieron módulos, pantallas de producto nuevas ni capacidades de negocio fuera del WIP concurrente marcado como no confirmado.  
**Dispositivo de prueba:** Samsung Galaxy A06 (`SM-A065M`), serial `R8YYA17KR3V`.  
**Política de prueba:** escrituras aisladas; **sin** publicación Meta real; **sin** mensajes a clientes.

---

## 1. Commits y árbol de trabajo

| Ítem | Valor |
| --- | --- |
| **Commit base** | `35080a0e92a8030ec393733545e7d7f2057b15e8` — `fix(control): crop Control photos to Meta feed 4:5 before publish` |
| **Commit final** | *Ninguno.* El trabajo de esta etapa está en **árbol de trabajo sin commit** sobre el base. |
| **Snapshot de revisión** | `review-stabilize-2026-10-03` (este paquete) |
| `origin/main` (remoto local) | `545c6e7` — el base `35080a0` está **1 commit ahead** de `origin/main` y es el hash reportado como desplegado en prod para brand-crop |

**Cómo leer el diff**

- `01-diff/DIFF-CONFIRMED-stabilize.patch` — cambios de estabilización (P0 + fricción) vs base `35080a0`.
- `01-diff/DIFF-UNCONFIRMED-branding-agenda.patch` — WIP concurrente (marca visual / Agenda) **no verificado** como parte de los P0.
- `01-diff/nuevos/` — contenido completo de archivos **nuevos** relevantes (no estaban en el base).

---

## 2. Entorno probado

| Ítem | Valor |
| --- | --- |
| **APK instalado en A06** | `homestead-control-1.1.4+6-isolated-debug.apk` (*no incluido en este ZIP*) |
| **versionName / versionCode** | `1.1.4` / `6` |
| **URL / API base probada** | `http://127.0.0.1:3000` vía `adb reverse tcp:3000 tcp:3000` |
| **Banner en app** | `ENTORNO DE PRUEBA · 127.0.0.1:3000` |
| **Backend de prueba** | `npm run control:dev` (aislamiento `HOMESTEAD_CONTROL_ISOLATED`, datos en `data/control-dev`) |
| **Commit del backend en prueba** | árbol local = base `35080a0` + WIP sin commit (álbum, contexto IA, actions, fricción) |
| **Backend producción `homestead.lat`** | Reportado en `35080a0` (brand-crop 4:5). **Sin** álbum / contexto IA / actions nuevas desplegadas |
| **Estado del despliegue** | **Gap abierto:** capacidades de esta etapa **no** están en VPS. No usar el APK aislado contra prod para álbum/contexto |

Detalle: `03-entorno/ENTORNO.md`.

---

## 3. Resultados comprobados (prioridad reportada)

| # | Problema observado | Causa raíz | Cambio realizado | Evidencia física A06 |
| --- | --- | --- | --- | --- |
| 1 | Vista previa distinta de la imagen a publicar (marca recortada / ausente) | El asset `BRANDED` ya traía 1080×1350 + watermark SE; Flutter usaba `BoxFit.cover` y recortaba la esquina con la marca | Preview con `BoxFit.contain`, carrusel con índice, zoom; media con `Cache-Control: no-store` | `02-evidencia/a06-stabilize/phone/01-preview-watermark.png`; también `a06-preview-album-note/phone/30-pending-preview-wm.png` |
| 2 | Varias fotos no salían como **una** publicación ordenada | Prod `35080a0` no tenía `publishMode=album` / ingest carrusel; flujo anterior degradaba a piezas separadas | Intake álbum → un `HC-` `CAROUSEL` con orden; publisher IG/FB carrusel (simulado en aislado) | Pieza `HC-2026-000015`; `02-evidencia/a06-stabilize/01-hc015-status.json`; slides `02-carousel-slide.png` |
| 3 | Nota no orientaba el texto de la IA | `job.description` se guardaba pero el copy fallback la ignoraba; Control **no** hace visión de fotos | `controlCopyFromContext`; UI «Contexto para la IA»; regenerate/save/update invalidan aprobación | `02-evidencia/a06-stabilize/phone/03-contexto-ia.png` |

**Pieza de revisión aislada (no publicada):** `HC-2026-000015` — `AWAITING_APPROVAL`, `publishMode=album`, `CAROUSEL`, 3 assets (`58,60,62`), dims `1080x1350`.

---

## 4. Fricción corregida (esta pasada)

| Problema observado | Causa raíz | Cambio | Evidencia |
| --- | --- | --- | --- |
| Mensaje de éxito genérico («abre cada pieza») tras álbum | Copy de UX asumía piezas separadas | Mensaje distinto álbum vs separado; no declara éxito de álbum si no es 1 pieza | Código en `content_create_screen.dart` + APK 1.1.4+6 |
| Al refrescar el detalle, el carrusel saltaba a foto 1 | Índice no se conservaba | Conservar índice si los assets siguen | Código `content_detail_screen.dart` |
| Doble pulsación en «Subir y generar» | Sin guard temprano | `_busy` al inicio de `_upload` | Código `content_create_screen.dart` |
| Timeout confuso / riesgo de reintento ciego | Snackbar no decía que el resultado es incierto | Aviso explícito: no asumir éxito ni reintentar solo | Código detalle |
| Volver de segundo plano sin revalidar | Lifecycle no revalidaba sesión/red | `ShellScreen` + `resumeFromBackground()` | Código `shell_screen.dart` / `session_controller.dart` |

---

## 5. Pruebas ejecutadas (resumen)

| Prueba | Resultado | Notas |
| --- | --- | --- |
| Login aislado + banner entorno de prueba | OK | Sin credenciales en este paquete |
| Crear/abrir álbum 3 fotos → 1 pieza | OK | `HC-2026-000015` |
| Preview con marca visible + `n/N` | OK | contain + watermark |
| Contexto IA → texto alineado al contexto | OK | Sin visión de imágenes |
| Publish Graph **simulado** (pieza anterior) | OK aislado | IDs `example.invalid/sim` — no Meta real |
| Publicación Meta live | **No ejecutada** | Pendiente autorización |
| Mensajes a clientes | **No ejecutados** | Política del pase |
| APK contra `https://homestead.lat` | **No** para álbum/contexto | Gap de deploy |

Capturas: `02-evidencia/`. READMEs locales sanitizados (sin contraseñas).

---

## 6. Gap APK ↔ backend desplegado

| Capacidad | Aislado (`127.0.0.1:3000` + WIP) | Prod `homestead.lat` (`35080a0`) |
| --- | --- | --- |
| Brand-crop 1080×1350 + watermark | Sí | Sí (commit base) |
| `publishMode=album` / CAROUSEL | Sí | **No desplegado** |
| Contexto IA → copy | Sí | **No desplegado** |
| Actions `regenerate_copy` / `save_copy` / `update_ai_context` | Sí | **Pendiente deploy** |
| Friction UX APK 1.1.4+6 | En teléfono de prueba | APK prod distinto / no alineado |

**Conclusión operativa:** el APK aislado **no** debe usarse contra producción para álbum/contexto hasta el deploy del backend WIP.

---

## 7. Pendientes (distintos de lo comprobado)

1. Deploy VPS del backend (álbum, contexto IA, actions, media no-store, watermark sRGB según WIP).
2. Build/firma APK producción (`API_BASE=https://homestead.lat`) e instalación controlada.
3. Prueba Meta autorizada de `HC-2026-000015` (o equivalente limpio en prod tras deploy).
4. Restaurar APK prod en el A06 cuando termine la campaña de prueba aislada.
5. **WIP no confirmado en este pase:** branding launcher/splash/login; Agenda/calendario — ver sección 8. Scripts de iconos fallaron (`extract_area`) en un intento previo.

---

## 8. Cambios no confirmados (WIP concurrente)

Incluidos en el ZIP para transparencia, **marcados UNCONFIRMED**:

- Identidad visual Android (iconos, splash, header de marca).
- Ajustes Agenda / citas / detalle de solicitud.
- Scripts `generate-control-android-icons.mjs`, `seed-agenda-a06-isolated.mjs`.

**No** formaron parte de la verificación P0 de estabilización. Fallos de tareas en background (regeneración de iconos Sharp; assign SQL por comillas PowerShell) **no** se dan por resueltos.

---

## 9. Relación de archivos y causa raíz (estabilización confirmada)

| Archivo | Rol del cambio | Causa raíz que atiende |
| --- | --- | --- |
| `apps/.../content_detail_screen.dart` | Preview contain, carrusel, contexto IA, timeout, índice | Preview ≠ publish; contexto; fricción refresh/timeout |
| `apps/.../content_create_screen.dart` | Labels álbum/contexto, mensaje éxito, debounce `_busy` | Álbum UX; doble toque; mensajes confusos |
| `apps/.../shell_screen.dart` | Lifecycle resume | Segundo plano / red |
| `apps/.../session_controller.dart` | `resumeFromBackground` | Sesión inconsistente al volver |
| `apps/.../api_client.dart` / `models.dart` | Contratos álbum/contexto/actions | Capacidad cliente alineada al backend WIP |
| `apps/.../config.dart` / `pubspec.yaml` | Base URL aislada / versión 1.1.4+6 | Entorno de prueba / trazabilidad APK |
| `src/lib/content-images.ts` | Branding/crop watermark sRGB | Asset final coherente con Meta 4:5 |
| `src/lib/content-publish.ts` | Carrusel / album publish path | Varias fotos → una publicación |
| `src/lib/content-multi-photo.ts` **(nuevo)** | Orden/media multi-foto | Álbum ordenado |
| `src/lib/content-types.ts` | Tipos `publishMode` / album | Contrato API |
| `src/lib/control-intake.ts` | Ingest álbum | Varias fotos → un job |
| `src/lib/control-service.ts` | Copy from context; actions invalidate approval | Nota ignorada por IA |
| `src/lib/content-photo-batch.ts` | Ajuste menor alineación | Consistencia batch |
| `src/app/api/admin/content/intake/route.ts` | Expone modalidad álbum | API intake |
| `src/app/api/admin/content/media/route.ts` | `Cache-Control: no-store` | Preview stale/caché |
| `src/app/api/admin/content/jobs/[publicId]/action/route.ts` | regenerate/save/update context | Acciones de copy/contexto |
| `src/app/api/admin/content/jobs/[publicId]/media/route.ts` **(nuevo)** | Media por job | Servir assets de revisión |

Lista CSV: `04-archivos/FILE-MANIFEST.csv`.

---

## 10. Contenido del ZIP / exclusiones

**Incluye:** informe, diffs, archivos nuevos relevantes, capturas A06, JSON de resultados sanitizados, manifiesto de entorno.

**Excluye:** `.env`, tokens, contraseñas, keystores, bases SQLite, `node_modules`, builds, **APK**, `login.json`, dumps UI XML, datos personales de clientes, binarios de iconos Android voluminosos (el WIP de branding se documenta; el patch de código fuente sí se incluye).

Contraseña de entorno aislado: **omitida** (solo en máquina de desarrollo).

---

## 11. Veredicto

Los tres fallos priorizados (preview, álbum, contexto IA) están **corregidos y comprobados en A06 aislado**. La fricción listada en §4 está aplicada en APK `1.1.4+6`. El riesgo principal restante es el **desfase con producción**: sin deploy del backend WIP, el comportamiento álbum/contexto **no** está garantizado en `homestead.lat`.
