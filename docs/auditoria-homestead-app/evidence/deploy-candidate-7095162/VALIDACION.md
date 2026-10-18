# Validación — separado por capa

## A) Validación local (hecha)

| Ítem | Resultado | Evidencia |
|-------|-----------|-----------|
| Coherencia reserva HS078 | **PASS** | `booking-coherence-7095162-review.zip` / `verify-booking-coherence-hs077.json` |
| SHA funcional | `7095162` | commit + review package |
| Ubicación geo vs problema | **PASS** (separado) | `b47f034` · `verify-location-geo-vs-problem.json` |
| Post-persist `fetch failed` reconciliado | **PASS** local | LOGS en review ZIP |
| Checkout limpio SHA | OK | worktree `homestead-deploy-candidate-7095162` porcelain vacío |
| Imagen candidata construida (VPS, sin activar) | OK | `sha256:eabbfb2b…9765` · running prod **sin cambio** |
| Scan sim/inject en imagen | sin destinos `8791` / `agent-dev` | `image-scan.txt` |

## B) Validación pendiente en VPS (tras autorización)

| Ótem | Estado |
|------|--------|
| Backup pre-cambio | **PENDIENTE** |
| Import + auth webhook v4 | **PENDIENTE** |
| Recreate `homestead_web` con candidata | **PENDIENTE** |
| Smoke chat nueva + conv n8n existente | **PENDIENTE** |
| Preflight/readonly post-deploy | **PENDIENTE** |
| Confirmar 0 citas duplicadas / reply=card=DB | **PENDIENTE** |

## C) Explicitamente NO PROBADOS

| Ítem | Estado |
|------|--------|
| FCM real en dispositivo | **NO PROBADO** |
| Recepción A06 física | **NO PROBADO** |

No bloquean la preparación del candidato de Concierge; sí deben quedar fuera del veredicto de este cierre.
