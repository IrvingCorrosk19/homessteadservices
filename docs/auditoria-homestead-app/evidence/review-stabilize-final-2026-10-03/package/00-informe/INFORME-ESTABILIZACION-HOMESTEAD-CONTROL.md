# Homestead Control — Informe de estabilización (final)

**Fecha:** 2026-10-03 (America/Panama)  
**Alcance:** estabilización de lo existente. Sin módulos nuevos de producto. Chat/llamadas siguen pausados.  
**Dispositivo:** Samsung A06 `R8YYA17KR3V`.  
**Política:** aislado; sin Meta real; sin mensajes a clientes.

---

## 1. Estado real fijado

| Ítem | Valor |
| --- | --- |
| **Commit base** | `35080a0` — crop 4:5 / brand-crop |
| **Commits estabilización** | `bc30898` backend · `cc81102` mobile · `877f324` evidencia |
| **Commit final** | `877f32429eba64565a6bea329571b9be0a43f477` |
| **APK en A06** | `1.1.5+7` aislado (`homestead-control-1.1.5+7-isolated-debug.apk`) |
| **API probada** | `http://127.0.0.1:3000` + `adb reverse` |
| **Backend activo** | `npm run control:dev` (CONTENT_DRY_RUN=false, Graph transport simulado) |
| **Prod `homestead.lat`** | Sigue en `35080a0` (sin álbum/contexto/idempotencia nueva) — **no desplegado** |

### Separación de trabajo

| Cubo | Estado | En esta entrega |
| --- | --- | --- |
| **Estabilización** (preview/álbum/contexto/idempotencia/solicitudes) | Verificado + commits | Sí |
| **Logo / identidad visual** | WIP local no verificado | No (queda fuera de commits) |
| **Agenda / calendario** | WIP local no verificado | No |

---

## 2. Carrusel completo (versión final) — comprobado

Pieza **nueva** (no reutilizar evidencia vieja como prueba del flujo): **`HC-2026-000016`**.

| Paso | Resultado | Evidencia |
| --- | --- | --- |
| 3 fotos distinguibles + contexto + una sola publicación | 1 folio `publishMode=album` | `RESULTS.json`, `01-album-job.json` |
| Reordenar persiste + limpia aprobación | OK | reorder tests PASS |
| Marca 1080×1350 | OK | `media/HC-2026-000016-slide1.jpg` |
| Aprobar + publicar con Meta **simulado vía publicador real** | IG+FB `published` | results en `01-album-job.json` |
| IG recibe 3 children + parent CAROUSEL | **PASS** (3 children, 1 carousel) | `sim-graph/HC-2026-000016-calls.json` |
| FB recibe `attached_media[0..2]` | **PASS** | mismo archivo |
| Modo separado 2 fotos → 2 folios | PASS (`HC-018`/`HC-019`) | RESULTS |
| A06 lista Contenido + banner aislado | PASS | `phone/04-contenido-list.png` |
| Preview con marca (pase previo + assets finales) | PASS | `a06-stabilize/phone/01-preview-watermark.png`, `a06-preview-album-note/phone/30-…` |

**Importante:** la simulación usa `createIsolatedGraphTransport` al final del publicador real (`publishInstagram` / `publishFacebook`), no un atajo dry-run que omite construir peticiones. En aislado `CONTENT_DRY_RUN=false`.

---

## 3. Duplicados / resultados inciertos — comprobado

| Caso | Resultado |
| --- | --- |
| Mismo `batchKey` álbum → no crea folio nuevo (`replayed`) | PASS |
| Mismo hash de fotos + **nuevo** `batchKey` → folio nuevo permitido | PASS (`HC-017`) |
| Misma `idempotencyKey` approve/publish → replay | PASS |
| Claim de recibo + `idempotency_inflight` | Implementado |
| IG ok + FB fail parcial | PASS (`HC-020`) |
| FB uncertain + bloqueo de reintento ciego (`uncertain_pending`) | PASS |
| Plataforma ya PUBLISHED no se reenvía (`skip_published`) | Cubierto por `nextPlatformAttempt` |

---

## 4. Contexto y aprobación

`controlCopyFromContext` **no llama a un modelo**. Es ensamblador de plantilla local:

- Con nota: `contexto + folio + CTA Homestead`.
- Sin nota / aislado: plantilla genérica / `isolatedCopyFallback`.
- `OPENAI_API_KEY` vacío en aislado → no hay proveedor que falle; el texto se construye en proceso.
- Contexto y copy editado se conservan; `save_copy` / reorder / `update_ai_context` invalidan aprobación.

Ver `COPY-BEHAVIOR.md` y `02-evidencia`.

---

## 5. Solicitudes y seguridad — comprobado (datos ficticios)

Matriz `control-physical-a06-matrix.mjs`: **24/24 PASS** (última corrida).

Incluye: rechazo, nota interna excluida, idempotencia, security mark/block confirm/reschedule, cancelación libera horario, reopen sin restaurar cita, solicitar info, notify fail_once + reintento sin dup, sesión revocada → 401, disposition sin auth → 401.

---

## 6. Pendientes / bloqueos (no certificación completa)

1. **Deploy VPS** del backend `bc30898`+ (álbum, contexto, idempotencia, disposition).
2. **APK prod** firmado contra `https://homestead.lat` alineado a ese backend (A06 sigue con APK **aislado** 1.1.5+7).
3. Meta live autorizado (no ejecutado).
4. WIP logo/Agenda **no** incluido ni verificado.
5. Detalle A06 a veces muestra spinner largo al abrir folio ya publicado tras reorder de tests; lista y assets finales OK — fricción menor pendiente de pulir en UI si se reproduce fuera de la batería de test.

---

## 7. Relación APK ↔ commits ↔ backend

| Capa | Identificador |
| --- | --- |
| Backend verificado | `bc30898` (+ deps en `877f324` docs) sobre base `35080a0` |
| Mobile verificado | `cc81102` → APK `1.1.5+7` aislado |
| Entorno de prueba | `control:dev` @ `127.0.0.1:3000` |
| Entorno instalado ahora en A06 | APK aislado **incompatible con VPS actual** hasta deploy |

Plan de despliegue: `05-deploy/PLAN-DEPLOY-REVERSION.md` — **no ejecutado**.
