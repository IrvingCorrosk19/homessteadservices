# Configuración efectiva — corrida limpia

Leída por el proceso Next (`:3095`) y scripts de verificación locales.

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
- `CONCIERGE_INTERNAL_SECRET` ← `data/n8n-isolated/.secret`
- `OPENAI_API_KEY` / `OPENAI_TEXT_MODEL` / `OPENAI_CONCIERGE_MODEL` ← `.env.local`

## Control push (sim)

- `CONTROL_PUSH_ENABLED=true`
- `CONTROL_PUSH_SUBJECT_ID=op:2`
- `CONTROL_PUSH_ASSIGNEE_ALIASES=op:2,Irving CORRO,Irvin`
- `N8N_CONTROL_PUSH_WEBHOOK_URL=http://127.0.0.1:8791/control-push`
- `HOMESTEAD_CONTROL_ISOLATED=false`
- `DATA_DIR=<repo>/data/agent-dev`

## Asignación de responsable (recordatorios)

`createAppointment` **no** auto-asigna operador (sin regla de negocio de autoasignación).

Camino administrativo existente (probado en lab):
1. `POST /api/admin/appointments/[appointmentId]` con `{ "action": "assign", "assignedTo": "op:2" }`
2. Handler: `src/app/api/admin/appointments/[appointmentId]/route.ts` → `setAppointmentAssignee(appointmentId, assignedTo)` (`src/lib/control-push.ts`)
3. `syncAppointmentPushReminder(appointmentId)` programa reminder solo si `assigneeMatchesPushSubject(assignedTo)` contra `CONTROL_PUSH_SUBJECT_ID` / `CONTROL_PUSH_ASSIGNEE_ALIASES`

Sin asignación coincidente → reminder `scheduled:false` (`reason: not_assigned_to_subject`).

## Lab inject (solo carrera concurrente)

- `CONCIERGE_TEST_INJECT` o archivo `DATA_DIR/.concierge-test-inject`
- Flag usado: `BUSY_SLOT_AFTER_OFFER` (leído por `isTestInjectionActive` en `src/lib/concierge/test-injection.ts`)
- Inerte si `NODE_ENV=production`

## Workflow / prompt

- Workflow lab: `homestead-concierge-turn-v4` (import local n8n isolated)
- Agent prompt version: ver `AGENT_PROMPT_VERSION` / `promptHash` en turnos exportados
