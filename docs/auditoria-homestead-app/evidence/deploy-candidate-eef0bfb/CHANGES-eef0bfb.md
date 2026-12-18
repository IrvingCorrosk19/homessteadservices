# Cambios en `eef0bfb` (sobre `7095162`)

SHA: `eef0bfbaa59e31c0e906eb0760e24e29d30392ff`  
Padre funcional: `7095162a8783a08d0300864c6866b67f331a48b9` (coherencia reserva HS077/HS078).

**No se incorporó WIP ajeno** (móvil, deploy scripts WIP, docs WIP, etc.). Solo los 4 paths del commit.

## Clasificación

| Path | Tipo | Explicación |
|------|------|-------------|
| `src/lib/concierge/supervised-improvement.ts` | **Compilación / packaging** | Módulo importado por el árbol de Concierge pero ausente en git; sin él `tsc` / `next build` fallan. No introduce producto nuevo: habilita imports ya referenciados. |
| `src/lib/concierge/agent-turn.ts` (`clientAffirmsCancellation`) | **Compilación** | El símbolo ya se usaba en el archivo; faltaba el import. Sin cambio de lógica: solo resuelve el typecheck. |
| `src/lib/service-request-service.ts` (`conversationId?: string`) | **Compilación tipada (habilita path ya escrito)** | Añade el campo opcional a `ServiceRequestInput` para que el lifecycle pueda tipar `conversationId` → `service_requests.conversation_id`. El comportamiento de vinculación ya estaba en lifecycle/`service-requests`; sin el tipo el build fallaba. No se reescribió la lógica de negocio en este commit. |
| `.dockerignore` (`data` → `/data` + `/data/**`) | **Packaging imagen** | Evita excluir `src/data` del contexto Docker. Sin esto la imagen pierde datos estáticos de la app. No cambia runtime de Concierge. |

## Qué NO es este commit

- El fix de coherencia de reserva (`resolveLiveVisit`, guard `alreadyScheduled`, reconcile post-persist) vive en **`7095162`**.
- `eef0bfb` **no** altera políticas de cancelación, booking ni motor n8n más allá de permitir que el código ya escrito compile y empaquete.

## Reproducibilidad

Build de producción: git archive / worktree limpio de `eef0bfb`, **OVERLAYS=none**.  
Imagen: `sha256:535037c763c6372b9b120bb4a7c26734d681a550532ed22cff677082f8b231e7`.
