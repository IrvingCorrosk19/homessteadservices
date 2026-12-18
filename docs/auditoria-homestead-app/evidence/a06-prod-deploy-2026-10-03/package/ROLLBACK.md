# Rollback exacto (PRODUCCIÓN)

Prioridad: volver al código anterior **conservando** /opt/apps/homestead/data y .env.

```bash
docker tag homestead-homestead_web:pre-control-20261003-180519 homestead-homestead_web:latest
cd /opt/apps/homestead/deploy/vps
docker compose --project-name homestead up -d --no-deps --force-recreate homestead_web
sleep 8
curl -sS http://127.0.0.1:3091/api/health
curl -sS http://127.0.0.1:3091/api/ready
docker ps --filter name=homestead_web
```

Opcional (identidad): echo 35080a0e92a8030ec393733545e7d7f2057b15e8 > /opt/apps/homestead/DEPLOYED_SHA  
(SHA que corría antes de este deploy.)

**No** restaurar automáticamente /opt/backups/homestead-pre-control-20261003-180519 sobre la DB viva salvo corrupción.
