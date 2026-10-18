# Entrega — conversión comercial Control (2026-10-18)

## Inventario reutilizado

Ver `INVENTARIO.md` (clientes, solicitudes, `revenue_quotes`/`followups`, UTM, roles admin).

## Cambios

| Capa | Commit / artefacto |
|---|---|
| Backend comercial | `5888b8e` — `control-commercial.ts`, `/commercial`, `/quotes`, `queue=`, summary |
| APK | `1.3.0+20` · SHA-256 `4E432C68AF22EBDE9299DF02F87CF94EFFA761877277242EFF686FEFBD586D00` |
| Contacto/nav previo | `de69ba4` |
| Gate Telegram ops | `df95906` · prod `OPS_TELEGRAM_ENABLED=false`, content/Meta intactos |

## Migración / rollback

- Schema lazy: `commercial_*` en leads + `revenue_contact_log`.
- Rollback app: imagen web previa + APK anterior; datos comerciales aditivos (no destruye ops).

## Pruebas

Matriz completa en `MATRIZ.md`. Físico A06: listado, detalle, marcador, registro contacto, editor cotización, preview≠enviada, filtros Por atender.

## Pendientes

Fixtures sintéticos; refinamiento roles técnico; sin CRM nuevo ni ads.
