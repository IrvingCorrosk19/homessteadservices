# Matriz — Widget remote E2E (recertificación limpia)

**Conv:** `5cabd97b-b52e-48f2-adf6-903db5f056a0`  
**Base previa (historial):** `c09afe7` + ZIP 2026-10-17 (archivado en `_historial-2026-10-17/`)  
**Commit a certificar:** `c121bd0` (tip; código funcional en `9296f93`)  
**Entorno:** Next `:3095`, n8n lab `MODE=remote` v4, sim push `:8791`, SQLite `data/agent-dev`  
**Datos sintéticos:** Ana Vargas / `+50766779901` / Punta Pacífica  
**Leyenda:** PASS | FAIL | BLOCKED | NO PROBADO

## Recorrido funcional (navegador limpio — sin repair writes)

| # | Paso | Resultado | Evidencia |
|---|------|-----------|-----------|
| 1 | Nueva conversación + fuga fregadero | **PASS** | CAPTURAS/01; turns |
| 2 | Contacto/ubicación (Ana Vargas, 6677-9901, Punta Pacífica) | **PASS** | HS-2026-000016 plumbing NEW |
| 3 | Consulta horarios / inquiry “¿Tienen a las 2?” no reserva | **PASS** | Tool book blocked; sin cita hasta selección |
| 4 | “Me sirve 2:00 p. m.” → reserva 14:00 | **PASS** | HA-b47860fd CONFIRMED 14:00; card when 14:00 |
| 5 | requestCard.when/serviceLabel tras book | **PASS** | when=`2026-10-18 14:00`, Plomería |
| 6 | “Quiero reprogramar, pero todavía no sé cuándo” no cambia cita | **PASS** | Sigue 14:00 |
| 7 | Reprogramar a 10:00 a. m. | **PASS** | DB 10:00 RESCHEDULED; **card when=`2026-10-18 10:00`** (antes fallaba en 14:00) |
| 8 | Deny: “sí, pero no canceles” | **PASS** | Reply: solicitud 016 + cita 10:00 siguen activas (desde DB) |
| 9 | Deny: “no confirmo” | **PASS** | Misma honestidad persistida |
| 10 | Deny: “todavía no” | **PASS** | Cita sigue; sin cancel inventada |
| 11 | Cancel A — solo cita | **PASS** | HA CANCELLED; HS016 NEW abierta; slot liberado |
| 12 | Segundo servicio “por separado, registra electricidad” sin repair | **PASS** | HS017 electrical; card **Electricidad**; 016 intacta; solo 2 folios del teléfono |
| 13 | Cancel B — solicitud completa 017 | **PASS** | HS017 CANCELLED; 016 sigue NEW |
| 14 | Negativa cancel cuando no hay cita | **PASS** | “no tienes ninguna cita programada…” |

## Recordatorios (sim — no FCM físico)

| Caso | Resultado | Evidencia |
|------|-----------|-----------|
| Asignación responsable | **PASS** | `setAppointmentAssignee(id,'op:2')` (control-push; createAppointment no auto-asigna) |
| Fire positivo PENDING → sim | **PASS** | outbox `control.push.appointment_reminder` DELIVERED; sim `:8791`; clave incluye HA-b47860fd / 14:00 |
| Idempotencia re-process | **PASS** | segundo due no duplica outbox |
| Tras reprogramar: revision 14:00 no re-despacha | **PASS** | verify-cancelled-reminder-for; CANCELLED/SENT viejos no aumentan outbox |
| Tras cancel: no nuevo fire | **PASS** | status CANCELLED → sync `scheduled:false` |
| FCM real / A06 físico | **NO PROBADO** | explícito |

## Auth unitaria (slots / cancel)

| Caso | Resultado |
|------|-----------|
| Me sirve 2pm → 14:00 | **PASS** (`scripts/test-concierge-operation-auth.ts`) |
| No me sirve 2pm | **PASS** |
| 2:00 a. m. ≠ 14:00 | **PASS** |
| ¿Tienen a las 2? inquiry | **PASS** |
| Oferta vencida | **PASS** |
| Reschedule sin cuándo | **PASS** |
| Modelo con horario distinto al cliente | **PASS** |
| Horario ocupado concurrentemente | **NO PROBADO** (navegador) | Código: `toolBookAppointment` refresca slots y no afirma éxito; no se inyectó carrera en esta corrida |

## Variables efectivas (leídas por el código en esta corrida)

| Variable | Valor efectivo |
|----------|----------------|
| `DATA_DIR` | `data/agent-dev` |
| `AI_CONCIERGE_ENABLED` | `true` |
| `AI_CONCIERGE_ENGINE` | `n8n` |
| `AI_CONCIERGE_N8N_MODE` | `remote` |
| `AI_CONCIERGE_AGENT_VERSION` | `v4` |
| `AI_CONCIERGE_DRY_RUN` | `false` |
| `AI_CONCIERGE_REAL_MODEL` | `true` |
| `AI_CONCIERGE_CREATE_LEADS` | `true` |
| `AI_CONCIERGE_TURN_TIMEOUT_MS` | `90000` |
| `N8N_CONCIERGE_AGENT_V4_WEBHOOK_URL` | `http://127.0.0.1:5679/webhook/homestead-concierge-turn-v4` |
| `CONCIERGE_INTERNAL_SECRET` | (lab `.secret`, length 48) |
| `CONTROL_PUSH_ENABLED` | `true` |
| `CONTROL_PUSH_SUBJECT_ID` | `op:2` |
| `CONTROL_PUSH_ASSIGNEE_ALIASES` | `op:2,Irving CORRO,Irvin` |
| `N8N_CONTROL_PUSH_WEBHOOK_URL` | `http://127.0.0.1:8791/control-push` |
| `HOMESTEAD_CONTROL_ISOLATED` | `false` |
| `OPENAI_TEXT_MODEL` / concierge model | `gpt-4o` (desde `.env.local`) |

## Historial

Intentos / ZIP anterior: `_historial-2026-10-17/` (no usar para declarar cierre).

## No hecho

- Deploy VPS / producción.
- FCM físico dispositivo (A06).
