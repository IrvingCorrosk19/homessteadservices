# MANIFEST — concierge-agent-v4-delivery (v4.1)

## Arquitectura (no tools-inside-n8n)

`n8n webhook (path v4) → POST /api/internal/concierge/agent_turn → OpenAI tool loop + business tools → finalize_turn`

## Archivos de código (repo)

- `src/lib/concierge/operation-auth.ts` **(nuevo)**
- `src/lib/concierge/agent-turn.ts`
- `src/lib/concierge/business-tools.ts`
- `src/lib/concierge/turn-store.ts` (claimTurn, agent_version)
- `src/lib/concierge/n8n-coordinator.ts`
- `src/lib/concierge/packed-extraction.ts`
- `src/lib/concierge-flags.ts`
- `n8n/homestead-n8n-concierge-agent-turn.json` (path v4)
- `n8n/homestead-n8n-concierge-agent-turn-v4-canary.json`
- `n8n/homestead-n8n-concierge-agent-turn-v4-lab.json` (lab sin creds)
- `scripts/test-concierge-agent-journey.mjs`
- `scripts/test-concierge-operation-auth.mjs`
- `scripts/test-concierge-claim-and-auth-integration.mjs`
- `scripts/test-concierge-remote-full-journey.mjs`
- `tools/n8n-isolated/import-cli.mjs`

## Docs

- `ARQUITECTURA-IMPLEMENTADA.md`
- `DEPLOY-Y-ROLLBACK.md`
- `MATRIZ-PRUEBAS.md`
- `MEMORIA-Y-AUTORIZACION.md`
- `RESUMEN-EJECUTIVO.md`

## Evidencia

- `EVIDENCIA/browser-remote-hs-2026-000009.png`
- `EVIDENCIA/remote-journey-RESULTS.json`
- `TRANSCRIPCIONES/remote-journey-r1.json`
- `docs/auditoria-homestead-app/evidence/concierge-*` (corridas timestamped)
- `docs/auditoria-homestead-app/evidence/browser-e2e-widget-remote/` (widget remoto 12 pasos)
- `docs/auditoria-homestead-app/evidence/browser-e2e-widget-remote-2026-10-17.zip` (sanitizado)
- `MATRIZ-BROWSER-REMOTE-E2E.md` / `RUNBOOK-BROWSER-REMOTE-LOCAL.md`

## No incluido / no desplegado

- Activación en n8n compartido del VPS
- Secretos / API keys
- FCM real / recepción física (pendiente explícito)
