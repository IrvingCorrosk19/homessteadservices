# Validación — candidato reproducible `eef0bfb`

## A) Hecho (este cierre)

| Ítem | Resultado | Evidencia |
|------|-----------|-----------|
| Overlays en commit (sin WIP ajeno) | OK | `eef0bfb` · `CHANGES-eef0bfb.md` |
| Worktree limpio + typecheck | **PASS** `TSC_EXIT=0` | worktree `homestead-deploy-candidate-eef0bfb` · `typecheck.log` / `BUILD-LOCAL.txt` |
| Build producción Docker (sin overlays) | OK | digest `sha256:535037c7…231e7` · `OVERLAYS=none` |
| Health imagen aislada `:3099` | **200** | `vps-build-20261017-220218/ISOLATED_HEALTH.txt` |
| Cancel: una confirmación ejecuta una vez | **PASS** | `verify-cancel-single-confirm.json` |
| Vinculación `conversationId` → `service_requests.conversation_id` | **PASS** | `verify-conversationid-link.json` |
| Reserva → corrección dirección → una sola cita | **PASS** | `verify-booking-coherence-hs077.json` |
| Pines engine / `agent_version` + nota rollback | **PASS** | `verify-agent-version-pin.json` · `CONVERSATION-TRANSITION.md` |
| Prod sin mutar | OK | `DEPLOYED_SHA=d104ad6` · `81f7069b…` |

## B) Reutilizado (no afectado / no repetido)

| Ítem | Evidencia previa |
|------|------------------|
| Coherencia reserva package review | `booking-coherence-7095162-review.zip` / paquete `deploy-candidate-7095162/` |
| Ubicación geo vs problema | PASS `b47f034` · `verify-location-geo-vs-problem.json` |
| Comparación RO prod | `deploy-candidate-7095162/PROD-READONLY-COMPARE.md` (prod identity sin cambio) |

## C) Pendiente tras autorización (VPS)

| Caso | Estado |
|------|--------|
| Backup pre-cambio | **PENDIENTE** |
| Import + auth webhook v4 | **PENDIENTE** |
| Recreate `homestead_web` con candidata | **PENDIENTE** |
| Smoke chat nueva + conv n8n existente en prod | **PENDIENTE** |

## D) Explicitamente NO PROBADOS

| Ítem | Estado |
|------|--------|
| FCM real en dispositivo | **NO PROBADO** |
| Recepción A06 física | **NO PROBADO** |

No bloquean la preparación del candidato de Concierge; quedan fuera del veredicto de este cierre.
