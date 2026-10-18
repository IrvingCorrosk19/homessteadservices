# Control conversión comercial — 2026-10-18

## Precondiciones (contacto/nav)

Ya cerradas en `../control-contact-nav-2026-10-18/MATRIZ.md` · commit `de69ba4` · APK 1.2.4+19 PASS físico A06.  
Telegram ops permanece `OPS_TELEGRAM_ENABLED=false` (content/Meta intactos).

## Inventario

Ver `INVENTARIO.md`.

## Backend desplegado

| Campo | Valor |
|---|---|
| Imagen | `sha256:3646c93edf8e4a6115801d915c74061c939f3c692c48d4d5e0d6240f8e9c0e87` |
| Health | 200 |
| OPS_TELEGRAM | false |
| CONTROL_PUSH | true |
| Migración | columnas `commercial_*` + `revenue_contact_log` (lazy en runtime) |
| Rollback | `docker tag homestead-homestead_web:pre-ops-telegram-off-…` o imagen previa `7715c73b…` + recreate |

## APK

| Campo | Valor |
|---|---|
| Versión | `1.3.0+20` |
| SHA-256 | `220679670C1846D6AAE33BC3225DB4A34B6E618786AEC48DDF01E60996F5B414` |
| Archivo | `homestead-control-1.3.0+20.apk` |
| Install A06 | **PENDING** — USB desconectado al momento del build |

## Matriz pruebas

| ID | Capacidad | Tipo | Resultado |
|---|---|---|---|
| C0 | Contacto/nav previo | Físico A06 | PASS (evidencia previa) |
| Q1 | Totales cotización | Unit `scripts/test-control-commercial.mjs` | PASS |
| A1 | Detalle incluye `commercial` | API | PASS (`detailHasCommercial`) |
| A2 | Registrar contacto | API | PASS |
| A3 | Idempotencia doble toque | API | PASS (`idempotentDup`) |
| A4 | Guardar borrador cotización total 60 | API | PASS (`HQ-2026-000004`) |
| A5 | Colas `queue=` | API | PASS |
| A6 | Funnel (sin inventar cobrado) | API | PASS (`valorCotizado=0` en DRAFT) |
| F1 | Filtros + UI cotización en APK | Físico A06 | PENDING USB |

Evidencia API: `api-journey-result.json` (folio `HS-2026-000163`, sin tokens).

## Pendientes

- Reconectar A06 e instalar `1.3.0+20` (firma compatible, `-r`).
- Smoke físico: filtros Por atender → registrar contacto → cotización → preview portapapeles (sin envío).
- Limpieza fixtures comerciales de prueba cuando convenga.
