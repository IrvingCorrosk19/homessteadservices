# Configuración efectiva — cierre coherencia reserva 7095162

Sin secretos. Leída por Next `:3095` durante `verify-booking-coherence-hs077.mjs`.

## Concierge / n8n
- `AI_CONCIERGE_ENABLED=true`
- `AI_CONCIERGE_ENGINE=n8n`
- `AI_CONCIERGE_N8N_MODE=remote`
- `AI_CONCIERGE_AGENT_VERSION=v4`
- `AI_CONCIERGE_DRY_RUN=false`
- `AI_CONCIERGE_REAL_MODEL=true`
- `AI_CONCIERGE_CREATE_LEADS=true`
- `AI_CONCIERGE_TURN_TIMEOUT_MS=90000`
- `N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL=http://127.0.0.1:5679/webhook/homestead-concierge-turn-v4`
- `N8N_CONCIERGE_TURN_WEBHOOK_URL=http://127.0.0.1:5679/webhook/homestead-concierge-turn`
- `DATA_DIR=<repo>/data/agent-dev`
- `CONCIERGE_BASE_URL=http://127.0.0.1:3095`
- `CONCIERGE_INTERNAL_SECRET` ← `data/n8n-isolated/.secret` (no incluido)
- `OPENAI_API_KEY` / modelos ← `.env.local` (no incluidos)

## Control push (sim, no ejercitado en este cierre)
- `CONTROL_PUSH_ENABLED=true`
- `CONTROL_PUSH_SUBJECT_ID=op:2`
- `N8N_CONTROL_PUSH_WEBHOOK_URL=http://127.0.0.1:8791/control-push`

## Inyecciones
- Flujo principal HS078: **ninguna** (`.concierge-test-inject` ausente)
- Camino post-persist HS079: se intentó `REPLY_AFTER_PERSIST_FAILURE`; el fallo observado fue natural `fetch failed` tras persistir `HA-4340771d` (misma reconciliación)

## Separación
- Ubicación PASS: SHA `b47f034` → carpeta `SEPARADO-ubicacion/`
- Este paquete: solo coherencia reserva SHA `7095162`
