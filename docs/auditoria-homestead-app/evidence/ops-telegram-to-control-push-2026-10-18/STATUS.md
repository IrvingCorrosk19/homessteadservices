# STATUS — Retirada Telegram ops → Control Push

## Cerrado 2026-10-18

| Paso | Estado |
| --- | --- |
| Inventario | HECHO |
| Push físico A06 (solo token `db721756c0e3`) | **PASS** — ver `INFORME-FISICO.md` |
| Gate `OPS_TELEGRAM_ENABLED` versionado | **df95906** |
| Deploy prod flag `false` | **HECHO** — ver `DEPLOY-RESULT.md` |
| Post: push sí / Telegram ops no | **PASS** (`HS-2026-000149` shade; `HS-2026-000148` outbox 1ms) |
| Cleanup fixtures | HECHO |
| Content Telegram | Intactos |

SHA gate: `df95906` · Image (corte inicial): `sha256:7715c73b…` · Backup: `/opt/backups/concierge-n8n-pre-20261018-070853`

## Re-enable temporal (APK contacto/nav)

Durante corrección APK Control (WhatsApp/Call + deep link) se reactivó `OPS_TELEGRAM_ENABLED=true` para no cortar ops hasta PASS físico de recepción + apertura de detalle.

## Re-off post PASS nav (mismo día)

| Campo | Valor |
| --- | --- |
| Motivo | Matriz contacto/nav A06 PASS (`de69ba4`, APK `1.2.4+19`) |
| Env | `OPS_TELEGRAM_ENABLED=false` (efectivo en contenedor) |
| Control Push | `CONTROL_PUSH_ENABLED=true` |
| Health | HTTP 200 |
| Push post-reoff | `HS-2026-000163` → shade `phone/70-reoff-shade.png` |
| Evidencia APK | `../control-contact-nav-2026-10-18/MATRIZ.md` |
