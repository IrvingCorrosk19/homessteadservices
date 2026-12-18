# RESUMEN — Candidato Concierge `eef0bfb`

## Veredicto

**Candidato listo para autorización de despliegue controlado.  
Producción sin cambios. FCM real y recepción física pendientes.**

## 1) SHA y artefacto

| Campo | Valor |
|-------|--------|
| SHA final | `eef0bfbaa59e31c0e906eb0760e24e29d30392ff` |
| Padre funcional | `7095162` (coherencia reserva) |
| Image ID local | `sha256:535037c763c6372b9b120bb4a7c26734d681a550532ed22cff677082f8b231e7` |
| Tag | `homestead-homestead_web:candidate-eef0bfb` |
| Registry digest | *ninguno* (no push) |
| Overlays en build | **none** |

## 2) Ajustes incorporados (`eef0bfb` sobre `7095162`)

Ver `CHANGES-eef0bfb.md` y `DIFF-UNBLOCK.patch`.

| Archivo | Por qué faltaba en `7095162` | Tipo | Prueba a repetir |
|---------|------------------------------|------|------------------|
| `supervised-improvement.ts` | Importado pero nunca versionado | Compilación | typecheck/build limpio |
| import `clientAffirmsCancellation` | Uso sin import | Compilación | cancel “sí” / soft-ask |
| `conversationId?:` en `ServiceRequestInput` | Tipo incompleto para lifecycle | Tipado (habilita path) | vinculación + folio ajeno |
| `.dockerignore` `/data` | `data` excluía `src/data` | Packaging | imagen sin romper assets; `SRC_DATA` |

Sin stubs, sin desactivar typecheck, sin WIP ajeno.

## 3) Reproducibilidad

- Worktree limpio: `C:\Proyectos\homestead-deploy-candidate-eef0bfb` @ `eef0bfb`, porcelain vacío.
- `tsc --noEmit` → **0**.
- Build producción: Docker en VPS desde archive del SHA, **OVERLAYS=none**.
- Scan imagen: sin `.env`, sin sqlite de cliente, sin docs/evidence, sin inject; markers `supervised` + import presentes (`packaging-scan.txt`).
- Runtime secrets/config: compose/env host (`DATA_DIR`, webhooks, keys) — **fuera** de la imagen.

## 4) Pruebas

| Capa | Resultado |
|------|-----------|
| Dirigidas (cancel, deny, conversationId, folio, booking, pines, rollback pin) | **PASS** — ver `RESULTADOS-DIRIGIDOS.md` |
| Imagen aislada health | **200** |
| Ubicación geo vs problema | **Reutilizado** PASS `b47f034` (no afectado por unblock) |
| FCM / A06 físico | **NO PROBADOS** |
| Smokes en producción | **Pendientes** (post-autorización) |

## 5) Autorización que falta

Autorización explícita para ejecutar `PLAN-DESPLIEGUE.md` (orden sin ventana rota):

1. Backup + integridad (`manifest.json` / `SQLITE_INTEGRITY ok`)  
2. Passthrough Compose (`AI_CONCIERGE_AGENT_VERSION`, URL v4) + WF v4 inactivo  
3. Recreate imagen con **desired=v2** + `printenv` en contenedor  
4. Activar/verificar WF v4  
5. Flip **desired=v4** solo entonces  
6. Smokes sintéticos  

Rollback de “detener nuevas v4”: `PLAN-ROLLBACK.md` §A (mantener imagen+URL+WF v4).

**No autorizado aún:** mutar producción, notificaciones a clientes reales. FCM/A06 siguen pendientes.
