# Entorno de la estabilización

| Campo | Valor |
| --- | --- |
| Fecha prueba | 2026-10-03 America/Panama |
| Dispositivo | Samsung SM-A065M (A06), serial `R8YYA17KR3V` |
| APK | `homestead-control-1.1.4+6-isolated-debug.apk` (excluido del ZIP) |
| versionName | 1.1.4 |
| versionCode | 6 |
| ApplicationId | `lat.homestead.control` |
| API base (prueba) | `http://127.0.0.1:3000` |
| Transporte | `adb reverse tcp:3000 tcp:3000` |
| Backend local | `npm run control:dev` (aislamiento Control) |
| Commit base código | `35080a0e92a8030ec393733545e7d7f2057b15e8` |
| Commit final | *(sin commit — working tree)* |
| `origin/main` observado | `545c6e738491ea3d35abd64b8c562eec7b3b50eb` |
| Prod URL | `https://homestead.lat` |
| Prod commit reportado | `35080a0` (brand-crop); **sin** álbum/contexto WIP |
| Deploy estado | Backend estabilización **pendiente** de deploy VPS |
| Meta / clientes | Sin publicaciones ni mensajes reales |

## Piezas de prueba (aisladas)

| ID | Uso |
| --- | --- |
| HC-2026-000015 | Álbum 3 fotos pendiente de revisión (no publicado) |
| HC-2026-000009 | Álbum con publish **simulado** (Graph fake) |
