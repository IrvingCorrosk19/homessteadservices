# A06 — Incidencias detalle + notificaciones (2026-10-03)

## Entorno verificado

| Ítem | Valor |
| --- | --- |
| Dispositivo | Samsung Galaxy A06 `SM-A065M` / `R8YYA17KR3V` |
| APK instalado | `lat.homestead.control` **1.1.12 (14)** |
| Certificado | Android Debug — SHA-256 `f6fcdc3e0ffb4980be253d9c110fdd2c207c40370ec117f09abef2b4838220c5` |
| URL efectiva (Más → Servidor) | `https://homestead.lat` |
| Backend commit desplegado | `f4ad5c4270160fcedba426a3119151e6cc219022` |
| Imagen | `sha256:86f4b95ed3dd3181a9350b82a9b411d9562230f2cd8d901a2e603099b587ac7b` |
| Health / Ready | 200 / 200 |
| Backup / rollback | `/opt/backups/homestead-pre-control-20261003-185737` · `homestead-homestead_web:pre-control-20261003-185737` |
| Meta / cola | sin cambios |

Pre-fix: `GET /api/admin/service-requests/:id` → **HTTP 405**.  
Post-deploy (no auth): mismo path → **HTTP 401** `{ok:false,error:unauthorized}` (handler presente).

---

## Incidencia 1 — Detalle de solicitud no abre

### Causa raíz

El backend en producción solo exponía `PATCH` en `/api/admin/service-requests/[requestId]`. El APK hace `GET` por **ID interno** al abrir el detalle; el servidor respondía **405 Method Not Allowed**. No fue un bloqueo por `route.completed` (ese arreglo ya estaba en `ac8019b`).

### Corrección

Commit **`f4ad5c4`** — `fix(control): restore service-request detail GET for mobile`

Archivos:

- `src/app/api/admin/service-requests/[requestId]/route.ts` — handler `GET` + vista disposition
- `apps/homestead_control_mobile/lib/api/api_client.dart` — errores HTTP legibles
- `apps/homestead_control_mobile/lib/screens/request_detail_screen.dart` — empty-id / catch con reintento
- `apps/homestead_control_mobile/lib/screens/requests_screen.dart` — navegación lista→detalle
- `apps/homestead_control_mobile/pubspec.yaml` — `1.1.12+14`

Restricciones técnico/admin conservadas vía auth de sesión admin existente.

### Verificación física A06

1. Lista Solicitudes → abrir `HS-2026-000123` → detalle OK (historial vacío mostrado).
2. Atrás → abrir `HS-2026-000122` → detalle OK.
3. Atrás → Más confirma URL `https://homestead.lat`.
4. Logcat Flutter: **sin excepción** de detalle/API (solo ruido DNS `msys` ajeno).

Evidencia: `phone/VERIFY.txt`, XML sanitizados, capturas de lista/flujo; PNG de detalle con PII omitidos del paquete.

---

## Incidencia 2 — Notificaciones en el APK

### Qué existe hoy

| Canal | Estado |
| --- | --- |
| Avisos dentro de la app (inbox) | **NO IMPLEMENTADO** |
| Notificaciones sistema Android | **NO IMPLEMENTADO** |
| FCM / Firebase Messaging | **NO IMPLEMENTADO** |
| `flutter_local_notifications` | **NO IMPLEMENTADO** |
| Permiso `POST_NOTIFICATIONS` | **ausente** en manifests |
| Registro de device token / asociación usuario | **NO IMPLEMENTADO** |

Telegram y correo del backend **no** son notificaciones del APK. No hay sondeo en primer plano que sustituya push.

### Resultados por estado de app

| Estado | Resultado |
| --- | --- |
| Primer plano | **NO IMPLEMENTADO** |
| Segundo plano | **NO IMPLEMENTADO** |
| Cerrada normalmente | **NO IMPLEMENTADO** |

### Pendiente concreto (fuera de esta corrección)

Implementar infraestructura nueva: proveedor push (p. ej. FCM), permiso Android 13+, canal de notificación, registro de token ligado a operador/sesión y entorno, handlers FG/BG/killed y deep-link al detalle. **No improvisado aquí.**

---

## Despliegue

- Script VPS con backup previo y tag de rollback vigentes.
- `DEPLOY_OK` · integridad live OK · datos conservados (requests/appointments/content/sessions).
- APK `app-release.apk` instalado con `adb install -r` en A06.
