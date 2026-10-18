# Candidato de despliegue — coherencia reserva `7095162`

**Estado:** listo para **autorización**. **No desplegado. No activado.**

| Campo | Valor |
|-------|--------|
| SHA funcional | `7095162a8783a08d0300864c6866b67f331a48b9` |
| Worktree limpio | `C:\Proyectos\homestead-deploy-candidate-7095162` (detached, sin WIP) |
| Imagen candidata | `homestead-homestead_web:candidate-7095162` |
| Image ID | `sha256:eabbfb2ba0f5bed4009d770cdd91a00968e8cea21cae691ba3ac17a36c7f9765` |
| Tag sellado | `homestead-homestead_web:candidate-7095162-20261017-213630` |
| Producción actual | `DEPLOYED_SHA=d104ad6` · image `sha256:81f7069b…88ff7f1` (**sin cambiar**) |
| Evidencia local previa | `booking-coherence-7095162-review.zip` (PASS) |
| Ubicación | PASS `b47f034` — **separada** (no mezclar veredicto) |

## Archivos de este paquete

| Archivo | Contenido |
|---------|-----------|
| `PROD-READONLY-COMPARE.md` | Diff prod vs candidato (código/config/SQLite/n8n) |
| `PLAN-DESPLIEGUE.md` | Plan ejecutable + rollback sin restaurar SQLite vieja |
| `VALIDACION.md` | Local hecha / VPS pendiente / FCM·A06 NO PROBADOS |
| `SOURCE-ARTIFACT.txt` + `homestead-git-archive-7095162-*.tar` | Fuente exacta del SHA |
| `vps-build-20261017-213630/` | Log build, overlays, image id, scan |
| `BUILD-UNBLOCK-*.ts` | Overlay documentado (módulo faltante en git) |

## Overlays de build (obligatorios para imagen; no son el fix funcional)

`7095162` **no compila** tal cual en `next build` (typecheck). La imagen candidata aplicó solo desbloqueos:

1. `.dockerignore`: `data` → `/data` (evitar excluir `src/data`)
2. Añadir `supervised-improvement.ts` (importado desde `0191c65`, nunca commiteado)
3. Import `clientAffirmsCancellation` en `agent-turn.ts`
4. Quitar `conversationId` inválido de `persistServiceRequest(...)`

**Antes de autorizar producción:** conviene un commit de build-unblock encima de `7095162` (o amarrar overlays) para que el SHA desplegado sea reproducible sin parches en caliente.
