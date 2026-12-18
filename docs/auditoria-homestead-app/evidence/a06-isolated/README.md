# Evidencia A06 — etapa informe 13 (aislada)

Fecha: 2026-10-03 America/Panama. Dispositivo: Samsung A06 `R8YYA17KR3V`.

## Clasificación

| Tipo | Significado |
| --- | --- |
| **Implementación** | Código en repo (carrusel, disposición, security, Flutter). |
| **Simulación** | Meta Graph / SMTP / Telegram simulados en `control:dev` (`HOMESTEAD_CONTROL_ISOLATED`). Sin publicación real ni correo real. |
| **Prueba física** | Operador/ADB sobre UI del A06 contra backend aislado vía `adb reverse`. |
| **API aislada** | Mismas mutaciones autenticadas al `127.0.0.1:3000` que usa el APK aislado. |
| **Prueba real externa** | Meta/SMTP/clientes reales — **no ejecutada** (no autorizada). |

**No hay certificación completa de producción**: falta despliegue VPS + smoke real autorizado.

## Entorno durante la sesión aislada

| Ítem | Valor |
| --- | --- |
| Backend | `npm run control:dev` → `data/control-dev` |
| Password admin aislado | `control-local` (solo ese modo) |
| APK aislado | `apps/homestead_control_mobile/dist/homestead-control-1.1.0+2-isolated-debug.apk` |
| SHA-256 aislado | `8D92C37BB0D3A275180A58403A0FACF34B1D677B77F2AF46DB738DA59ECFFA1E` |
| API_BASE | `http://127.0.0.1:3000` (banner `ENTORNO DE PRUEBA`) |
| adb | `reverse tcp:3000 tcp:3000` |

## Resultados

| Prueba | Tipo | Resultado | Evidencia |
| --- | --- | --- | --- |
| Banner aislado + login | física | PASS | `02-login-isolated-banner.png`, `03-home-after-login.png` |
| Meta/mensajería simulados | simulación | PASS | `matrix-api-results.json` (metaCalls>0; notify SIMULATED) |
| Carrusel UI (CAROUSEL, 2 fotos) | física | PASS | `56-album-carousel.png`, `57-album-fotos.png` |
| Orden fotos invalida aprobación | física + API | PASS | `59-album-reordered-ui.png`; job → `AWAITING_APPROVAL` / `media_changed` |
| Eliminación foto | física + API | PASS | `62-album-after-remove-ui.png`; mediaCount=1 |
| Publicaciones separadas | física | PASS | `08`/`45` modalidad «una publicación por foto» |
| Rechazo / cancel / info / reopen | API aislada + UI forms | PASS | matrix + `41` cancel form, `49` reopen form, `39` botones |
| Nota interna ≠ mensaje cliente | física + API | PASS | `26`/`39` label «solo equipo»; matrix sin leak |
| Cancel libera horario | API aislada | PASS | cita `CONFIRMED`→`CANCELLED` |
| Security bloquea confirm/reschedule | API aislada + impl | PASS | HTTP 409 `security_review_required` |
| Doble toque idempotente | API aislada | PASS (fix + retest) | HS-2026-000005 A/B 200 `already=true` |
| Fallo parcial FB / retry sin dup IG | simulación | PASS | matrix |
| UNCERTAIN FB sin inventar éxito | simulación | PASS | matrix |
| Notify fail_once + reintento | simulación | PASS | PENDING→SENT |
| Sesión revocada | API aislada | PASS | logout → 401 |
| Publicación Meta real / msg cliente real | real externa | **NO EJECUTADA** | — |

Matriz JSON: `matrix-api-results.json` (25 PASS tras corrección doble-toque).

## Corrección en esta sesión

- Idempotencia de `reject`/`cancel` con misma `idempotencyKey` cuando ya está `CANCELLED` (`service-request-disposition.ts`).
- Endpoint solo-aislado `POST/GET /api/admin/control-dev/sim` + escenario notify `fail_once`.

## Estado del teléfono al cerrar

| Ítem | Valor |
| --- | --- |
| APK instalado | **producción** `homestead-control-1.1.0+2-debug.apk` |
| SHA-256 | `D677093C8E182E4968B0AF9DA1E70F7C925CB0A1DCE167081352C6CD33BED013` |
| API_BASE | `https://homestead.lat` (sin banner de prueba) |
| adb reverse | **eliminado** |
| Evidencia restore | `99-restored-prod-login.png` |

El backend `control:dev` local puede seguir corriendo en el PC; el teléfono **ya no** lo usa.
