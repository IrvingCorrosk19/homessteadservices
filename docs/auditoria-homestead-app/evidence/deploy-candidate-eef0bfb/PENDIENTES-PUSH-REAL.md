# PENDIENTES — Push real / FCM / A06 (NO PROBADOS)

Estos ítems **no bloquean** el empaquetado ni la autorización del candidato Concierge backend.  
**No** equivalen aceptación FCM API ≠ recepción física en dispositivo.

## Estado

| Ítem | Estado |
|------|--------|
| FCM real a dispositivo autorizado | **NO PROBADO** |
| Recepción física A06 | **NO PROBADO** |
| Abrir notificación → detalle correcto (físico) | **NO PROBADO** |
| Foreground / background / removed-from-recents | **NO PROBADO** |
| Distinción vs “Forzar detención” Android | **NO PROBADO** |

## Plan de comprobación posterior (dispositivo autorizado `op:2`)

Ejecutar **después** del deploy Concierge (o en ventana separada), con receptor real — no el sim `8791`.

1. **Nueva solicitud** → evento → outbox → n8n Control Push → FCM → recepción en dispositivo.  
2. **Cita asignada a `op:2`** → recordatorio ~30 min antes (verificar schedule real).  
3. **Reprogramación / cancelación** invalida el aviso anterior (no dispara el viejo).  
4. **Tap notificación** abre detalle correcto de la solicitud/cita.  
5. **Cerrar sesión** revoca/desvincula token según diseño existente.  
6. Probar: primer plano, segundo plano, app quitada de recientes.  
7. Documentar que “Forzar detención” es distinto y puede bloquear entrega hasta reabrir.

## Criterios de evidencia

- Capturas / logs FCM message id sin tokens completos  
- Correlación `appointment_id` / `public_id`  
- Confirmación operador en dispositivo físico  

## Relación con este candidato

Control Push webhook prod (`homestead-control-push`) **no se modifica** en el plan Concierge `eef0bfb`.  
El cierre del agente Concierge puede autorizarse con push marcado pendiente.
