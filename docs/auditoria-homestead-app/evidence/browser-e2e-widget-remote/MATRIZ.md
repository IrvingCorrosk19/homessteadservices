# Matriz — Widget remote E2E (recertificación limpia)

**Conv limpia (recorrido 7 puntos):** `5cabd97b-b52e-48f2-adf6-903db5f056a0`  
**Smoke post-fix carrera (chat API = widget):** Laura Smoke / HS-2026-000030 / HA-65c8ef6c  
**Base previa (historial):** `c09afe7` + ZIP 2026-10-17 (archivado en `_historial-2026-10-17/`)  
**Commit a certificar:** *(tip tras este paquete; código funcional `9296f93` + carrera concurrente)*  
**Entorno:** Next `:3095`, n8n lab `MODE=remote` v4, sim push `:8791`, SQLite `data/agent-dev`  
**Datos sintéticos (recorrido limpio):** Ana Vargas / `+50766779901` / Punta Pacífica  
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
| 7 | Reprogramar a 10:00 a. m. | **PASS** | DB 10:00 RESCHEDULED; **card when=`2026-10-18 10:00`** |
| 8 | Deny: “sí, pero no canceles” | **PASS** | Reply desde DB (solicitud + cita activas) |
| 9 | Deny: “no confirmo” | **PASS** | Misma honestidad persistida |
| 10 | Deny: “todavía no” | **PASS** | Cita sigue; sin cancel inventada |
| 11 | Cancel A — solo cita | **PASS** | HA CANCELLED; HS016 NEW abierta; slot liberado |
| 12 | Segundo servicio “por separado, registra electricidad” sin repair | **PASS** | HS017 electrical; card **Electricidad**; 016 intacta |
| 13 | Cancel B — solicitud completa 017 | **PASS** | HS017 CANCELLED; 016 sigue NEW |
| 14 | Negativa cancel cuando no hay cita | **PASS** | “no tienes ninguna cita programada…” |

## Recordatorios (sim — no FCM físico)

| Caso | Resultado | Evidencia |
|------|-----------|-----------|
| Asignación responsable | **PASS** | `setAppointmentAssignee(id,'op:2')` (control-push) |
| Fire positivo PENDING → sim | **PASS** | outbox `control.push.appointment_reminder` DELIVERED; sim `:8791` |
| Idempotencia re-process | **PASS** | segundo due no duplica outbox |
| Tras reprogramar: revision vieja no re-despacha | **PASS** | verify-cancelled-reminder-for |
| Tras cancel: no nuevo fire | **PASS** | status CANCELLED → sync `scheduled:false` |
| FCM real / A06 físico | **NO PROBADO** | explícito |

## Auth unitaria + carrera de horario

| Caso | Resultado | Evidencia |
|------|-----------|-----------|
| Me sirve 2pm → 14:00 | **PASS** | `scripts/test-concierge-operation-auth.ts` (27 asserts) |
| No me sirve 2pm | **PASS** | idem |
| 2:00 a. m. ≠ 14:00 | **PASS** | idem |
| ¿Tienen a las 2? inquiry | **PASS** | idem |
| Oferta vencida | **PASS** | idem |
| Reschedule sin cuándo | **PASS** | idem |
| Modelo con horario distinto al cliente | **PASS** | idem |
| Horario ocupado concurrentemente (book) | **PASS** | `verify-busy-slot-race.json` A_*: `slot_taken`, 0 citas, alternativas |
| Horario ocupado concurrentemente (reprogramar) | **PASS** | B_*: cita previa 14:00 conservada; msg “Conservamos tu cita…”; slots |
| Lab inject `BUSY_SLOT_AFTER_OFFER` | **PASS** | C_inject_busy_blocks_book |
| Smoke post-fix (chat = widget) book + card.when | **PASS** | `verify-smoke-slot-path.json` HA-65c8ef6c / when=`18:00` |

## Pruebas repetidas sobre la versión final (tras fix carrera)

Código tocado en tip: `concierge-tools.ts` (gate race book/reschedule + inject), `business-tools.ts` (alternativas en reschedule fail).

| Prueba | Re-ejecutada en tip |
|--------|---------------------|
| Auth unitaria slots/cancel | **Sí** |
| verify-busy-slot-race (DB + inject) | **Sí** |
| Smoke book + requestCard.when | **Sí** |
| Recorrido limpio completo navegador (Ana Vargas) | Evidencia previa en tip `9296f93`/`c121bd0`; no re-corrido UI completo (sin cambios en deny/card/2º servicio/cancel/reminders) |
| Reminder positivo/negativo | No re-corrido (sin cambios en control-push) |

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
| `CONCIERGE_TEST_INJECT` / `DATA_DIR/.concierge-test-inject` | lab-only; usado `BUSY_SLOT_AFTER_OFFER` (nunca `NODE_ENV=production`) |
| `CONTROL_PUSH_ENABLED` | `true` |
| `CONTROL_PUSH_SUBJECT_ID` | `op:2` |
| `CONTROL_PUSH_ASSIGNEE_ALIASES` | `op:2,Irving CORRO,Irvin` |
| `N8N_CONTROL_PUSH_WEBHOOK_URL` | `http://127.0.0.1:8791/control-push` |
| `HOMESTEAD_CONTROL_ISOLATED` | `false` |
| `OPENAI_TEXT_MODEL` / concierge model | `gpt-4o` (desde `.env.local`) |

## Historial

- Intentos / ZIP 2026-10-17: `_historial-2026-10-17/` (no usar para declarar cierre).
- ZIP 2026-10-18-recert: concurrente aún NO PROBADO → este tip lo cierra.

## No hecho

- Deploy VPS / producción.
- FCM físico dispositivo (A06).
