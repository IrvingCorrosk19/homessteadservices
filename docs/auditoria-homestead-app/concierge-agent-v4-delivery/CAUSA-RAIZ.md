# CAUSA RAÍZ — Por qué el Concierge “n8n” no era un agente

## Hechos (código + caso 141 + revisión)

1. `toolInterpret` / `toolRouteDecision` / `composeConversationalAsk` marcaban `modelCalled:false` / `usedModel:false`.
2. El WF prod `CAxj8CqpOL01WC9L` (53 nodos) era Switch determinístico sobre `nextAction`.
3. `OPENAI_*` configurado ≠ participación: el path remoto no invocaba chat.completions.
4. `wantsSlots` exigía `mañana` con tilde → “manana” caía en ASK_MISSING.
5. Meta-preguntas no matcheaban ops-qa → re-plantilla de zona.

## Causa raíz

Se confundió **orquestación n8n** con **agente conversacional**. n8n solo encadenaba HTTP; la “inteligencia” era regex + plantillas. Por eso HTTP 200 / DONE / engine=n8n no implicaban comprensión ni agenda.

## Corrección aplicada

- Un solo planificador conversacional: modelo con tools (`agent-turn.ts`).
- n8n v4 delgado: webhook → `agent_turn` → ack (sin Switch competidor).
- Validaciones de negocio siguen en tools backend.
- Parseo tipográfico de fechas en `concierge-datetime` + seed pre-modelo.
- FAQ oficial inyectada para meta ubicación.
- `modelCalled` y `agentTrace` reflejan la llamada real al proveedor.
