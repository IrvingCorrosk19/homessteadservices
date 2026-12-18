# Fase 1 — Qué está respondiendo (aislado)

**Fecha:** 2026-10-17  
**SHA base:** `da16411fdba9a6fef9eaa0b2dd3f550f31f18ede` (+ cambios locales de decisión conversacional, sin deploy VPS)  
**Stack:** Next aislado `http://127.0.0.1:3095` · n8n aislado `127.0.0.1:5679` · `AI_CONCIERGE_ENGINE=n8n` · `AI_CONCIERGE_N8N_MODE=remote` · `AI_CONCIERGE_DRY_RUN=true`

## Reproducción

### API (conversación nueva)

```
U: Hola
A: Hola, soy el asesor de Homestead. ¿En qué servicio te puedo ayudar hoy?
engine=n8n nextAction=GREET n8nExecutionId=249 modelCalled=false
```

### Browser (widget, Nueva solicitud)

```
U: hola
A: Hola, soy el asesor de Homestead. ¿En qué servicio te puedes ayudar hoy?
```

Historia previa en el mismo widget aún mostraba el defecto histórico:

```
U: olaa tengo una fgua debajo del lavamanos
A: Para completar el registro, ¿me compartes un teléfono de contacto?
```

Esa frase proviene del **coordinador local / plantilla de missing**, no de una respuesta del modelo.

## Identificación

| Pregunta | Evidencia |
|----------|-----------|
| SHA / config | `da16411` + working tree; aislado con n8n remote, dry-run leads |
| Proveedor / modelo | `OPENAI_CONCIERGE_MODEL` / `OPENAI_TEXT_MODEL` → default `gpt-4o` (flags); **compose actual no llama al modelo** (`usedModel: false`, `modelCalled: false`) |
| Llamada real al modelo | **No** en el turno “Hola” (plantilla GREET / compose) |
| Contexto | Conversación vacía: sin servicio, sin problema, contact INVALID |
| Rama | `GREET` → Reply greet / `greet_only` / `greet_open` |
| Sustituciones | Plantillas en `compose-conversational-ask` y nodo GREET de n8n; fallback local en `n8n-coordinator` tenía “Para registrar la solicitud…” |
| Papel de n8n | Orquesta: interpret → route_decision → Switch → GREET/compose → finalize_turn |

## Causa raíz (no “if hola”)

El sistema trataba **teléfono/zona como datos faltantes siempre**, incluso sin necesidad accionable. Si `route_decision` no clasificaba GREET (p. ej. fallo de turnId en remote, o texto no-saludo vacío de intención), caía en `ASK_MISSING` y `chooseNextQuestion` pedía teléfono → formulario disfrazado.

Corrección (local, revisable, **sin deploy**):

1. `hasActionableNeed` — contacto solo es “faltante” con servicio/problema/folio.
2. Sin necesidad → preguntar necesidad / saludo abierto (`ask_need_before_contact` / `greet_open`).
3. `route_decision` no mete phone/location en `missing` sin necesidad accionable.
4. Fallback local del coordinator usa `composeConversationalAsk` (ya no plantilla “completar registro”).
5. Tabla `concierge_improvement_incidents` + `maybeLogContactBeforeNeed` para mejora supervisada.

## Regresión

`node scripts/test-concierge-a01-greet.mjs` (BASE=3095)
