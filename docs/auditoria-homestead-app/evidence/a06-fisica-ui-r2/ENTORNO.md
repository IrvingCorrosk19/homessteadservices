# Entorno — cierre predeploy r2 + fisica_ui (2026-10-03)

| Campo | Valor exacto |
| --- | --- |
| Fecha cierre | 2026-10-03 ~11:30 America/Panama |
| Dispositivo | SM-A065M / R8YYA17KR3V / Android 15 |
| **APK instalado** | **1.1.6 / versionCode 8** (`install -r`, datos conservados) |
| APK archivo | `apps/homestead_control_mobile/dist/homestead-control-1.1.6+8-isolated-debug.apk` |
| SHA-256 | `6BC1D39173F9535A949F526B4D06EEEE2276E1263067AAC4DBD4316F82E5EE36` |
| Fuente pubspec | `1.1.6+8` (coincide con instalado) |
| API | `http://127.0.0.1:3000` + `adb reverse` |
| Backend | `control:dev` aislado (proceso vigente; **sin reinicio** para eludir rate limit) |
| Login aislado | política específica 40 intentos / 60s; éxito limpia contador |
| Git HEAD | `2964773eb9784d62637067a0333de47c7c3a6a7f` + working tree (versionado/recibos/login aislado) |
| Prod deploy | **NO** |

## fisica_ui (solo evidencia de dispositivo)

| Caso | Resultado | Evidencia |
| --- | --- | --- |
| preview watermark contain + álbum reorder | **PASS** | `EVID-preview-watermark-contain.png`, `EVID-album-fotos-reorder-controls.png` |
| disposición / notas internas / security forms | **PASS** | `EVID-solicitudes-lista.png`, `EVID-solicitud-disposicion-botones.png`, `EVID-security-form-modal.png`, `EVID-rechazo-reason-required.png` |

Las pruebas HTTP (`api_aislada` / `simulacion`) **no** cuentan como `fisica_ui`.

## Capturas antiguas

Las capturas ~07:00 del mismo día **no** forman parte de este cierre. Usar solo `evidence/a06-fisica-ui-r2/phone/EVID-*.png` y la secuencia numerada de esta corrida.
