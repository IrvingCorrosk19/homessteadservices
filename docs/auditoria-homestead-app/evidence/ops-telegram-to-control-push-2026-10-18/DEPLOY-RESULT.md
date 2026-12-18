# Deploy result — OPS_TELEGRAM_ENABLED=false

| Campo | Valor |
| --- | --- |
| SHA | `df959066b19856b901896c5dfae213b2f980e9f2` (`df95906`) |
| Imagen | `sha256:7715c73b36dddee58926bc9613dfe2763ec881066c6c03f686394efb08b62259` |
| Pre-tag rollback | `homestead-homestead_web:pre-ops-telegram-off-20261018-070907` (= `sha256:535037c7…` / eef0bfb) |
| Backup | `/opt/backups/concierge-n8n-pre-20261018-070853` |
| Env efectivo | `OPS_TELEGRAM_ENABLED=false` |
| Control Push | `CONTROL_PUSH_ENABLED=true` · subject `op:2` |
| Automation dispatch | `true` (outbox sigue drenando) |
| Content Telegram | Bot + webhook `…/webhook/homestead-content-studio` intactos |
| Health | HTTP 200 |

## Rutas desactivadas (solo entrega Telegram)

- `service_request.created` → n8n `N8N_HOMESTEAD_WEBHOOK_URL` + fan-out
- `service_request.cancelled` fan-out
- `notifyAppointmentEvent` (confirm/reprog/cancel/reminder Telegram)
- `notifyN8n` directo

## Conservado

- Control Push FCM (`N8N_CONTROL_PUSH_WEBHOOK_URL`)
- Outbox/auditoría/procesamiento
- Telegram contenido / aprobaciones Meta
- Lead/SLA/daily brief (fuera de este corte)

## Post-check

| Check | Resultado |
| --- | --- |
| Outbox SR `HS-2026-000148` | DELIVERED en **1 ms**, sin `N8nNotificationRequested` |
| Push post-deploy `HS-2026-000149` | Shade físico PASS · `phone/61-postdeploy-push-shade.png` |
| Telegram ops | No enviado (gate) |
| Fixtures A06 | CANCELLED |

## Rollback

```bash
cd /opt/apps/homestead/deploy/vps
sed -i 's/^OPS_TELEGRAM_ENABLED=.*/OPS_TELEGRAM_ENABLED=true/' .env
# imagen previa:
docker tag homestead-homestead_web:pre-ops-telegram-off-20261018-070907 homestead-homestead_web:latest
docker compose --project-name homestead up -d --no-deps --force-recreate homestead_web
# o restaurar .env.bak-ops-telegram-*
```
