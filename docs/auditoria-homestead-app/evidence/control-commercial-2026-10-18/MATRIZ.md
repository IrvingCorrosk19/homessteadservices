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
| Rollback | imagen previa `7715c73b…` + recreate; columnas comerciales son aditivas |

## APK

| Campo | Valor |
|---|---|
| Versión | `1.3.0+20` |
| SHA-256 | `4E432C68AF22EBDE9299DF02F87CF94EFFA761877277242EFF686FEFBD586D00` |
| Archivo | `homestead-control-1.3.0+20.apk` |
| Install A06 | **PASS** — instalada 2026-10-18 08:26 (`-r`, firma compatible) |
| Código | commit `5888b8e` |

## Matriz pruebas

| ID | Capacidad | Tipo | Resultado | Evidencia |
|---|---|---|---|---|
| C0 | Contacto/nav previo | Físico A06 | PASS | `../control-contact-nav-2026-10-18/` |
| Q1 | Totales cotización | Unit | PASS | `scripts/test-control-commercial.mjs` |
| A1 | Detalle incluye `commercial` | API | PASS | `api-journey-result.json` |
| A2 | Registrar contacto | API | PASS | idem |
| A3 | Idempotencia doble toque | API | PASS | `idempotentDup` |
| A4 | Borrador cotización total 60 | API | PASS | `HQ-2026-000004` |
| A5 | Colas `queue=` | API | PASS | |
| A6 | Funnel sin inventar cobrado | API | PASS | valor cotizado ≠ cobrado |
| F1 | Listado etapa/seguimiento/cotiz | Físico A06 | PASS | `phone/a10-list.png`, `phone/40-quote.png` |
| F2 | Detalle comercial + ops separado | Físico A06 | PASS | `phone/a20-detail.png`, `phone/b04-detail-sent.png` (Cotizada · ops NEW) |
| F3 | Marcador +507 (sin llamar) | Físico A06 | PASS | `phone/52-dialer.png` |
| F4 | Registrar contacto explícito | Físico A06 | PASS | `phone/54-sheet.png`, `phone/55-after-reg.png` |
| F5 | Editor cotización (conceptos, total, no factura) | Físico A06 | PASS | `phone/a30-quote.png`, `phone/a31-quote-scroll.png` (Guardar borrador) |
| F6 | Vista previa / portapapeles ≠ enviada | Físico A06 | PASS | `phone/a40-preview.png` snack: *NO se marcó como enviada* · sigue DRAFT |
| F7 | Filtro Nuevas sin contactar | Físico A06 | PASS | `phone/a51-nuevas.png` (sin HS-163 Cotizada) |
| F8 | Cotiz. pendientes vacía en DRAFT | Físico A06 | PASS | `phone/a63-queue-filter.png` |
| F9 | Cotiz. pendientes tras `mark_sent` admin | API+Físico | PASS | API `has163=true` · `phone/b03-cotiz-pending.png` SENT 60 PAB · historial `QUOTE_MARKED_SENT` en `phone/b04-detail-sent.png` |

Folio sintético: `HS-2026-000163` / `HQ-2026-000004` · sin llamadas ni mensajes a clientes reales.

## Criterio de cierre

Desde la APK: identificar oportunidad → contactar (WA/tel) sin auto-registro → registrar contacto → ver etapa/seguimiento → abrir cotización → preview sin marcar enviada → registrar envío admin → filtrar pendientes. Etapa comercial independiente de ops/cita/pago.

## Pendientes reales

- Limpieza de fixtures sintéticos A06 (`HS-2026-00016x`) cuando convenga.
- Roles técnico vs admin más finos (hoy sesión admin Control).
- No hay reseñas / campañas automáticas / agente de marketing en este alcance.
