# Aplicar / revertir `OPS_TELEGRAM_ENABLED`

**Solo después** de recepción física PASS en op:2 (ver `STATUS.md`).

## Preflight

1. Backup: `deploy/vps/backup-before-concierge-n8n.sh` o snapshot SQLite + `.env`.
2. Confirmar Control Push vivo: devices `op:2` sin revoke; `CONTROL_PUSH_ENABLED=true`.
3. Código con `ops-telegram-gate` desplegado (este cambio) **antes** o **junto** al flip de env.

## Apply (prod)

```bash
# en VPS
cd /opt/apps/homestead/deploy/vps
cp -a .env ".env.bak-ops-telegram-$(date -u +%Y%m%dT%H%M%SZ)"
grep -q '^OPS_TELEGRAM_ENABLED=' .env \
  && sed -i 's/^OPS_TELEGRAM_ENABLED=.*/OPS_TELEGRAM_ENABLED=false/' .env \
  || echo 'OPS_TELEGRAM_ENABLED=false' >> .env
docker compose up -d homestead_web
docker exec homestead_web printenv OPS_TELEGRAM_ENABLED
```

Post-check:

- Crear solicitud (o fixture): aparece en Control; **un** push a op:2; **cero** Telegram ops (n8n SR / fan-out / cita).
- Outbox `service_request.created` → DELIVERED con skip (`ops_telegram_disabled`), sin reintentos Telegram.
- Content Telegram: webhook/vars intactos; no publicar piezas reales para probar.

## Rollback

```bash
cd /opt/apps/homestead/deploy/vps
sed -i 's/^OPS_TELEGRAM_ENABLED=.*/OPS_TELEGRAM_ENABLED=true/' .env
# o restaurar .env.bak-ops-telegram-*
docker compose up -d homestead_web
docker exec homestead_web printenv OPS_TELEGRAM_ENABLED   # expect true
```

No borra workflows, bot token ni Control Push.

## Qué no hacer

- No poner `AUTOMATION_DISPATCH_ENABLED=false` (corta outbox entero).
- No vaciar `TELEGRAM_BOT_TOKEN` / no desactivar workflow content-studio.
- No desactivar `N8N_CONTROL_PUSH_WEBHOOK_URL`.
