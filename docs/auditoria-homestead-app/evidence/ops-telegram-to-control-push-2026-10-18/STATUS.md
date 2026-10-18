# STATUS — Retirada Telegram ops → Control Push

## Estado actual (2026-10-18)

| Paso | Estado |
| --- | --- |
| Inventario rutas | **HECHO** — ver `INVENTARIO.md` |
| Código `OPS_TELEGRAM_ENABLED` | **PREPARADO** (default `true`; no aplicado en prod) |
| Validación aislada del gate | **HECHO** — `node scripts/verify-ops-telegram-gate.mjs` |
| Recorrido backend Control Push op:2 | **LISTO** — env + devices; script `scripts/hs-a06-push-e2e.js` (scrubs automation_outbox) |
| Recepción física en APK | **PENDIENTE** — sin ADB (`List of devices attached` vacío) |
| Apagado Telegram ops en prod | **BLOQUEADO** hasta verificación física |
| SHA desplegado con flag off | N/A (no desplegado) |

## Verificación física requerida (op:2 / A06)

Antes de poner `OPS_TELEGRAM_ENABLED=false` en prod:

1. Conectar A06 (`R8YYA17KR3V`), app Homestead Control autenticada como operador verificado.
2. `KEEP_OPEN=1` + `hs-a06-push-e2e.js` (solo op:2; automation_outbox scrubbed → sin Telegram ops ni clientes).
3. Confirmar en dispositivo (no basta FCM accepted / outbox DELIVERED):
   - Nueva solicitud en shade (BG / retirado de recientes)
   - Recordatorio de cita asignada
   - Tap → detalle/agenda correcta, sin pantalla roja ni duplicados
   - Cancel/reprog invalida reminder anterior
4. Documentar PNGs/XML en esta carpeta.
5. Entonces: backup → `OPS_TELEGRAM_ENABLED=false` + redeploy compose → post-check sin Telegram ops, content Telegram intacto.

## Rollback (cuando se aplique el apagado)

1. En `/opt/apps/homestead/deploy/vps/.env`: `OPS_TELEGRAM_ENABLED=true` (o eliminar la línea).
2. `docker compose up -d homestead_web` (sin rebuild si solo cambia env).
3. Verificar: nueva solicitud genera entrega n8n/Telegram; Control Push sigue igual.

## Nota

Última recepción física documentada: `a06-push-live-2026-10-16` (PASS). Esta tarea exige re-verificación antes del apagado; no se reutiliza ese PASS como cierre.
