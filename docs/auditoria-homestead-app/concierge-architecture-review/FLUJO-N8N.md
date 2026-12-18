# FLUJO N8N — Workflow activo (sanitizado)

**ID:** `CAxj8CqpOL01WC9L`  
**Nombre:** HOMESTEAD — Concierge Turn Coordinator (prod v2)  
**Export:** `workflows/prod-active-CAxj8CqpOL01WC9L-sanitized.json`  
**Repo:** `workflows/repo-homestead-n8n-concierge-turn.prod.json` (`active: false` en archivo; se activa tras import)

## Naturaleza del workflow

| Pregunta | Respuesta |
|----------|-----------|
| ¿Coordina un agente LLM en n8n? | **No.** No hay nodos AI Agent / OpenAI Chat en el summary de 53 nodos. |
| ¿Secuencia determinística? | **Sí** — Switch sobre `nextAction` + IF book/upsert. |
| ¿Solo llama a un coordinador backend? | **Sí en esencia:** cada Tool\* es HTTP al backend; Plan nextAction es Code que lee la respuesta de `route_decision`. |
| ¿Combinación? | Orquestación determinística **externa** + inteligencia/reglas **dentro** de Homestead web. |

---

## Cadena principal

```
Webhook Turn
  → Normalize Turn          (turnId, conversationId, executionId)
  → Tool interpret          (POST …/interpret)
  → Tool route_decision     (POST …/route_decision)
  → Plan nextAction         (Code: extrae nextAction)
  → Switch nextAction
       ├ BUSINESS_CONTACT → Tool business_contact → Reply → finalize → Ack
       ├ CANCEL_*         → cancel ask/confirm tools → Reply → finalize → Ack
       ├ GREET            → Reply greet → finalize → Ack
       ├ SECOND_SERVICE   → Tool second_service → Reply → finalize → Ack
       ├ HUMAN            → Tool human_handoff → Reply → finalize → Ack
       ├ BOOK             → Tool book → IF ok? → Reply / fallback availability+compose
       ├ RESCHEDULE       → IF has slot → reschedule : availability+compose
       ├ CHECK_AVAILABILITY → upsert before? → check_availability → compose_ask slots → Reply
       ├ DIGITAL_LOCK / LOCKOUT → upsert + compose_ask kind → Reply
       ├ UPSERT_AND_CONTINUE → upsert → IF ok → compose folio : compose missing
       └ ASK_MISSING (default) → compose_ask missing → Reply
  → Tool finalize_turn
  → Ack (respondToWebhook)
```

Timeouts HTTP tool típicos en JSON repo: ~20s, `neverError: true`.

---

## Nodos (53) — resumen por tipo

| Nombre | Tipo | Rol |
|--------|------|-----|
| Webhook Turn | webhook | Entrada POST; headerAuth |
| Normalize Turn | set | Bind ids |
| Tool interpret | httpRequest | Extracción/state |
| Tool route_decision | httpRequest | Decide nextAction |
| Plan nextAction | code | Normaliza campo para Switch |
| Switch nextAction | switch | Rama |
| Tool / Reply * | httpRequest / code | Ejecuta acción + arma reply |
| Book ok? / Upsert ok? / Reschedule has slot? | if | Bifurcación ok |
| Tool finalize_turn | httpRequest | Persiste reply_json DONE |
| Ack | respondToWebhook | Devuelve executionId al backend |

Lista completa de nombres: ver `nodeSummary` en el JSON sanitizado.

---

## Comparación prod vs JSON repo

| Aspecto | Prod DB | Repo `.prod.json` |
|---------|---------|-------------------|
| Nombre | igual | igual |
| active | true | false (import inactivo) |
| path webhook | homestead-concierge-turn | igual |
| credenciales | ids reales (redactados en export) | `REPLACE_AFTER_CREATE` |
| Nodos | 53 | debe alinearse al builder `scripts/build-concierge-n8n-prod-workflow.mjs` |

**Comprobado:** estructura de nombres de nodos del export VPS coincide con el diseño prod v2 del repo.  
**No cerrado aquí:** hash de cada Code node vs archivo local (revisar diff del JSON empaquetado).

---

## Credenciales / datos omitidos

- Header auth values → `[REDACTED]`
- pinData / staticData / executions → no incluidos
- Variables n8n: `HOMESTEAD_INTERNAL_BASE` (forma: `http://homestead_web:3000`) — valor no volcado
