# Matriz PASS/FAIL/NO PROBADO

| Caso | Entorno | Resultado |
|---|---|---|
| Lifecycle route.completed (cancel/confirm/reject sin red screen) | Aislado A06 | PASS |
| Backend deploy 6cb4208 healthy/ready | Producción | PASS |
| Backup WAL + restore aislado | Producción | PASS |
| Flags DRY_RUN/publish/mode intactos | Producción | PASS |
| Login API admin + listados | Producción | PASS |
| APK install -r misma firma debug | A06 | PASS |
| API_BASE https://homestead.lat / sin banner aislado | APK | PASS |
| Login UI + sesión en A06 contra prod | Producción física | BLOQUEADO (USB desconectado tras install) |
| Diálogo seguridad teclado+cancelar en prod | Producción física | NO PROBADO |
| Preview marca de agua / orden carrusel UI | Producción física | NO PROBADO |
| Publish Meta live con esta versión | Producción | NO PROBADO |
| Mensajes reales a clientes | Producción | NO EJECUTADO |
