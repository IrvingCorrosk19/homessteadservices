# Plan de despliegue y reversión (NO EJECUTADO)

## Alcance exacto

Desplegar commits de estabilización Control:

1. `bc30898` — backend álbum/contexto/idempotencia/disposition  
2. `cc81102` — no se despliega al VPS (es Flutter); se usa para build APK prod **después**  
3. `877f324` — docs/evidencia (opcional en VPS)

Base previa en VPS: `35080a0` (brand-crop).

### Migraciones SQLite (automáticas al arrancar)

- `content_jobs.media_order_json` / `publish_mode` (si faltan)
- `control_action_receipts.request_hash`
- columnas disposition/security en `service_requests`
- tablas outbox/audit disposition (vía `service-request-disposition` / migraciones en `service-requests.ts`)

No hay migración SQL manual aparte del boot de la app.

### Media

- Nuevos assets BRANDED 1080×1350 siguen en `DATA_DIR/content/…`
- Respaldo: copiar árbol `DATA_DIR` completo (SQLite + media) **antes** del deploy

## Respaldo consistente

1. Pausar Content Studio / aprobaciones nuevas (opcional pero recomendado).  
2. Snapshot del proceso:  
   - `homestead.sqlite` (+ `-wal`/`-shm` si aplica, o checkpoint)  
   - directorio `content/` / media  
3. Etiquetar backup con hash previo (`35080a0`) y timestamp.

## Reversión compatible

1. Restaurar binarios/código a `35080a0`.  
2. Restaurar SQLite+media del backup **del mismo instante**.  
3. Piezas creadas solo con álbum (`publishMode=album`) tras el deploy no existían en `35080a0`; al revertir con DB nueva se pierden, o al restaurar backup desaparecen — **aceptable** si el backup es pre-deploy.  
4. No hace falta down-migration de columnas nuevas (SQLite las ignora en código viejo si no se leen).

## Post-deploy health

1. `GET /` 200  
2. Login admin web + Bearer móvil (smoke)  
3. `GET /api/admin/control/session` (prod: isolated=false)  
4. Crear 1 pieza **separada** de prueba aislada en staging si existe; en prod solo con datos de prueba autorizados  
5. No publicar Meta real en el canary sin autorización

## APK producción

- Build release con `API_BASE=https://homestead.lat` desde `cc81102` (o HEAD que lo contenga).  
- **No** instalar en A06 hasta que VPS tenga `bc30898+`.  
- Estado actual A06: aislado 1.1.5+7 → mantener hasta ventana de deploy.

## Estado actual (hoy)

- **No desplegado.**  
- A06: APK aislado.  
- VPS: funcionalidad álbum/contexto **ausente**.
