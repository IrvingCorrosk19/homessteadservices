# PROMPT Y HERRAMIENTAS

## Modelo efectivo (aislado verificado)

- Proveedor: OpenAI `https://api.openai.com/v1/chat/completions`
- Modelo: `gpt-4o` (`OPENAI_TEXT_MODEL` / fallback `conciergeModel()`)
- Temperature: 0.4
- Flag: `AI_CONCIERGE_REAL_MODEL=true` permite OpenAI aunque exista aislamiento Control

## Prompt

- Archivo: `codigo/src/lib/concierge/agent-prompt.ts`
- Versión: `hs-agent-v1.0-2026-10-17`
- Hash observado en traces: `1a6fee73d71571e3` (cambia si editas el texto)
- Marcadores build: `CONCIERGE_PROMPT_VERSION=hs-concierge-v4.0-agent`, `CONCIERGE_BUILD_MARKER=v4.0-agent`

## Tools expuestas al modelo

`get_context`, `save_facts`, `list_services`, `answer_official_faq`, `business_contact`, `upsert_request`, `check_availability`, `book_appointment`, `reschedule`, `prepare_cancel`, `confirm_cancel`, `second_service`, `human_handoff`, `reconcile_request`

Todas ejecutan vía fachada backend; `customerConfirmed` del modelo **no** autoriza cancel/book por sí solo.

## Observabilidad por turno

`reply_json` incluye: `modelCalled`, `promptVersion`, `agentTrace` { model, promptHash, providerRequestId truncado, latencyMs, promptTokens, completionTokens, toolsProposed, toolsExecuted, exception }.
