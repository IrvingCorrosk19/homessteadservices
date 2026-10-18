# Control contacto + navegación push — A06 (2026-10-18)

**Dispositivo:** R8YYA17KR3V · SM-A065M · `adb devices -l` OK  
**APK:** `1.2.4+19` · SHA-256 `49BFF9A6FD10EE8984E907034321497D0D21B534DDAB187EA7E89E962DF53D4C`  
**Backend:** `https://homestead.lat` · push single-device hash prefix `db721756c0e3`  
**Telegram ops:** se mantuvo operativo durante estas pruebas; corte selectivo pendiente post-PASS.

## Causas raíz

1. **WhatsApp / llamada:** el detalle no usaba de forma fiable el teléfono del cliente de la solicitud (riesgo de destinatario comercial). Corregido con `ClientPhone` (+507 local PA, sin duplicar prefijos) + `wa.me` / `tel:` editables, sin envío ni marcación automática.
2. **Notificación → detalle (cold start):** `registerAfterAuth()` llamaba `endLogout()`, que **borraba** el destino pendiente guardado por `getInitialMessage` antes de que `RootGate` lo consumiera → app abría Inicio. `endLogout` ya no limpia pending; solo `beginLogout` / `clearPendingNavigation`.

## Contrato payload → navegación

| `data.type` | `data.id` | Destino |
|---|---|---|
| `service_request` | folio `HS-YYYY-######` | `RequestDetailScreen(publicId)` |
| `appointment` | id `HA-…` | Agenda focus + detalle HS vinculado (`highlightAppointmentId`) |

No se usan URLs arbitrarias del payload como rutas confiables. Folio ≠ id de cita.

## Matriz física

| ID | Caso | Resultado | Evidencia |
|---|---|---|---|
| A | WhatsApp → destinatario cliente | **PASS** | `phone/23-whatsapp.png`, `25-wa-compose.png` (chooser / compose; sin envío) |
| B | Texto editable, sin auto-envío | **PASS** | compose abierto, no enviado |
| C | Llamar → marcador número cliente | **PASS** | `phone/24-dialer.png` (+507…) |
| D | Teléfono ausente/inválido | **PASS** (unit + UI snackbar) | `test/client_phone_test.dart` |
| E | Nueva solicitud → detalle (BG / proceso) | **PASS** | `61-shade-e`→`62-tap-e` HS-155; `74-g-after-wait` HS-157 |
| F | Recordatorio → cita/solicitud | **PASS** | `81-tap-f` HA+HS; `90-mas` “Cita del aviso” |
| G | App retirada / proceso muerto → detalle | **PASS** | `am kill` pid vacío → `72-shade-g`→`74` HS-157 (≠ force-stop) |
| H | Sin sesión → login → destino | **PASS** | `163-out` Entrar → `166-h` HS-162 |
| I | Doble toque → una pantalla | **PASS** | 1 back sale del detalle (`82-double`) |
| J | Registro no disponible | **PASS** (código) | UI error/reintentar en detalle; sin pantalla roja en suite |
| K | Logout limpio | **PASS** | `131-out` / `163-out` Entrar, sin Exception |

Notas: no se enviaron WhatsApp ni se completaron llamadas. Push solo al token A06 autorizado. PASS no declarado por HTTP 200/FCM alone.

## Archivos clave

- `lib/util/client_phone.dart`
- `lib/screens/request_detail_screen.dart`
- `lib/push/push_service.dart`
- `lib/main.dart`
- `test/client_phone_test.dart`, `test/push_deeplink_test.dart`

## Pendientes

- Corte selectivo Telegram ops (`OPS_TELEGRAM_ENABLED=false`) tras este PASS.
- Limpieza fixtures A06 `HS-2026-00015x` / `HA-A06-E2E-*` en DB cuando convenga.
- Layout “Estudio activo…” vertical en Inicio (ajeno a este corte; no bloquea contacto/nav).
