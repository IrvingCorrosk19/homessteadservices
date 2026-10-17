# Diagnóstico: loop «dame tu teléfono» (n8n remote)

Fecha: 2026-10-17 · Stack: Next aislado `:3095` + n8n `:5679` · `AI_CONCIERGE_ENGINE=n8n`

## Causa raíz (con evidencia)

| Capa | Qué decide | Qué redacta |
|------|------------|-------------|
| n8n WF | Tras `interpret` + `route_decision`, si `nextAction=ASK_MISSING` llama `compose_ask` kind=`missing` y luego `finalize_turn` | No redacta |
| Backend `toolRouteDecision` | Si falta teléfono/zona y no hay folio → **ASK_MISSING** (gate de **acción**, no de conversación) | No |
| Backend `toolComposeAsk` (**antes**) | Plantilla fija si falta teléfono | **Sí — texto rígido** |
| Modelo OpenAI | **No se llama** en esta rama | — |

Archivo/nodo:

1. `src/lib/concierge/business-tools.ts` → `toolComposeAsk` (antes ~L931–934):
   `if (missing.includes("teléfono")) reply = "Para completar el registro, ¿me compartes un teléfono de contacto?"`
2. Workflow aislado / prod: rama `ASK_MISSING` → Tool compose_ask missing → Reply missing → finalize.
3. `engine=n8n` + status `DONE` **no** implican participación del modelo.

### Hipótesis evaluadas

| Hipótesis | Resultado |
|-----------|-----------|
| Gate de teléfono retorna antes de la IA | **Sí** — ASK_MISSING → compose_ask template; cero llamadas al modelo |
| Workflow solo selecciona plantillas | **Sí** en ASK_MISSING / slots / lockout |
| No se incorporan hechos nuevos a la respuesta | **Sí** — extract sí podía guardar apartamento/duration; compose los ignoraba |
| Un guard reemplaza respuesta útil | No era el caso principal |
| Contexto no llega al modelo | N/A — el modelo no participa en esta rama |
| Otra causa | Falso positivo de zona: `en el baño` / `en la noche` se guardaban como `location` |

## Antes (defecto)

Transcript histórico (`concierge-n8n-remote-2026-10-16T19-57-09`):

```
U: olaa tengo una fgua debajo del lavamanos
A: Para completar el registro, ¿me compartes un teléfono de contacto?
```

Caso real reportado (misma plantilla en ambos turnos si el 2º mensaje difería el teléfono).

## Después (corrección)

Composer conversacional en backend; n8n sigue igual (sin nuevo workflow).

Caso real (×3 conversaciones nuevas — ver REPORT.md):

```
U: Tengo una fuga… debajo del lavamanos.
A: Anoto: debajo del lavamanos. Voy recopilando… ¿me compartes un teléfono? Si prefieres darlo después…

U: Antes del teléfono: es un apartamento y la fuga empezó ayer en la noche.
A: Anoto apartamento y empezó ayer en la noche. Voy recopilando… Entendido con el teléfono. ¿En qué zona o barrio estás?
```

- Persistencia: `propertyType=apartment`, `facts.duration`, `facts.contactDeferred=1`, `problemLocation`.
- `usedModel` / `modelCalled`: **false** (redacción determinista anclada a estado/intención).
- Suite A–J: ver `RESULTS.json` — ALL CHECKS PASSED.

## Cambios concretos

- Nuevo `src/lib/concierge/compose-conversational-ask.ts`
- `toolComposeAsk` / `interpret` / `route_decision` usan contexto estructurado + ack de hechos nuevos
- `extractDuration` reconoce «ayer en la noche»
- `looksLikeScheduleLocationCandidate` rechaza «la noche»
- `extractLocation` rechaza «el baño» / cocina como zona
- Corrección dual teléfono+zona (`isLocationExplicitCorrection`)
- Script de prueba: `scripts/test-concierge-phone-loop-fix.mjs`

## Despliegue / rollback (NO ejecutado)

**Deploy (cuando se apruebe):**

1. Desplegar commit de esta corrección al VPS (código Next; tools internas).
2. Workflow n8n: **sin cambio obligatorio** (misma API `compose_ask`).
3. Smoke aislado: caso real A ×2; E todo-junto; H agendar.

**Rollback:**

1. Revertir commit del composer / restaurar imagen anterior.
2. Comportamiento vuelve a plantilla «Para completar el registro…» (defecto conocido).
3. No tocar Meta ni otros workflows.
