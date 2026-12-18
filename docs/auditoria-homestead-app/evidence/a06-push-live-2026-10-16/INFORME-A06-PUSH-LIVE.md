# A06 — Control Push físico live (2026-10-16)

## Entorno

| Ítem | Valor |
| --- | --- |
| Dispositivo | Samsung Galaxy A06 `SM-A065M` / `R8YYA17KR3V` |
| APK | `lat.homestead.control` **1.2.2+17** |
| API | `https://homestead.lat` |
| Subject | `op:2` (3 dispositivos registrados; FCM accepted 3/3) |
| Fixture solicitud | `HS-2026-000133` |
| Fixture cita | `HA-A06-E2E-mvbmtc0c` · `2026-10-16` · **20:01** (Panamá) · RESCHEDULED |
| Canal Android | `homestead_control_alerts` |
| Evidencia | `docs/auditoria-homestead-app/evidence/a06-push-live-2026-10-16/` |

Nota: FCM accept ≠ recepción física. Este informe cierra la verificación en shade + tap.

---

## Resultados

| Paso | Resultado | Evidencia |
| --- | --- | --- |
| Backend E2E outbox→n8n→FCM (solicitud + recordatorio) | **PASS** | `backend-report.txt` — `n8n_http=200`, `fcmAccepted=3` |
| Shade: Nueva solicitud `Homestead · HS-2026-000133` | **PASS** | `phone/10-shade.png`, `phone/21-shade-repost.png` |
| Tap solicitud → detalle (sesión autenticada) | **PASS** | `phone/22-detail-solicitud.png` — título `HS-2026-000133`, sin `invalid_id` / Reintentar |
| Shade: Recordatorio `Homestead · 2026-10-16 · 20:01 (Panamá)` | **PASS** | `phone/10-shade.png`, `phone/19-shade-rem.png` |
| Tap recordatorio → Agenda con cita fixture | **PASS** | `phone/20-after-rem-tap.png` — `20:01`, `Reprogramada`, `HA-A06-E2E-mvbmtc0c`, `HS-2026-000133` |

### Observaciones de prueba

1. Tras `am kill` la sesión local se perdió; el primer tap abrió login. Con sesión activa, deep-link funciona.
2. La notificación de solicitud inicial se consumió en un tap pre-login; se reenvió FCM con payload idéntico (`control.push.new_request`) e idempotency nueva para re-verificar tap→detalle.
3. UI Automator en Flutter aporta poco texto; el veredicto de detalle/Agenda se basa en capturas PNG + dumpsys notification.

---

## Criterio de cierre

**A06 Control Push físico: PASS** — recepción en shade y navegación correcta para solicitud y recordatorio.
