# Runbook local — widget remote E2E (sin VPS)

## Prerrequisitos

- Next en `:3095` con `CONCIERGE_ENGINE_MODE=remote` apuntando a n8n lab.
- Workflow lab `homestead-concierge-turn-v4` activo; `DRY_RUN=false`; modelo real.
- Sim push receptor en `:8791` (o URL configurada en `N8N_CONTROL_PUSH_WEBHOOK_URL`).
- SQLite: `DATA_DIR=data/agent-dev`.

## Helpers

```bash
node scripts/peek-hs.mjs HS-2026-000013
node scripts/peek-turns.mjs <conversationId>
node scripts/peek-outbox-hs.mjs HS-2026-000013 HS-2026-000015
node scripts/peek-slot-reminders.mjs 2026-10-18 HA-4507c3ec
npx tsx scripts/verify-cancelled-reminder-nodispatch.mjs
node scripts/export-browser-e2e-evidence.mjs <conversationId>
```

## Fixes incluidos en este cierre

- Auth 12h↔24h para chips de slot hablados.
- Clear offer post-book; regex `reprogram\w*`.
- Deny cancel: `clientDeniesCancellation` + no inventar cancel sin tool.
- Second service: no contaminar HS activa; park + crear folio con trade nuevo (`electrical`).

## Prohibido

- Completar pasos del recorrido certificable por API.
- Deploy / cambios en VPS desde este paquete.
