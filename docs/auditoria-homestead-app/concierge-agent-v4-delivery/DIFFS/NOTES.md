# DIFFS — notas

Cambios principales en working tree (rama `feat/concierge-real-agent`):

**Nuevos**
- `src/lib/concierge/agent-turn.ts`
- `src/lib/concierge/agent-prompt.ts`
- `n8n/homestead-n8n-concierge-agent-turn.json`
- `scripts/test-concierge-agent-core.mjs`
- `scripts/test-concierge-agent-journey.mjs`

**Modificados (concierge)**
- `n8n-coordinator.ts` — local/remote → agent
- `business-tools.ts` — `agent_turn` + wantsSlots tipográfico
- `operations-qa.ts` — FAQ barrio/meta
- `concierge-datetime.ts` — atre/tarde, mediodía
- `service-requests.ts` / lifecycle — `conversation_id`
- `concierge-knowledge.ts` — v4.0-agent markers
- `concierge-flags.ts` — real model flag
- `turn-protocol.ts` — modelCalled/agentTrace
- `api/internal/concierge/[action]/route.ts` — allowlist agent_turn

El árbol local sigue sucio con cambios ajenos (móvil Control, media, scripts VPS). No se tocaron en esta entrega.
