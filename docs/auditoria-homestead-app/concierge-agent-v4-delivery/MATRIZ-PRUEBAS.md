# MATRIZ DE PRUEBAS — v4.1 (auth + canary)

Leyenda: **PASS** | **FAIL** | **PARCIAL** | **NO PROBADO**

| ID | Caso | Resultado | Evidencia |
|----|------|-----------|-----------|
| A01 | Saludo modelCalled, no phone-first | PASS | remote journey + browser |
| A03 | Problema lavamanos → plomería | PASS | browser + API |
| META | Aclaración barrio / no template loop | PASS | remote journey |
| DATOS | Nombre+zona+teléfono PA válido → HS | PASS | HS-2026-000006 / 000009 |
| AGENDA | Preferencia mañana 3 tarde (typos) | PASS | journey tools check_availability |
| AUTH-R1 | Reconcile cross-conversation opaco | PASS | claim-auth integration |
| AUTH-C1 | Cancel: sí / no / no confirmo / sí pero no canceles / confirmo hora | PASS | operation-auth unit + integration |
| AUTH-C2 | Target change / consumed / expired / same-turn prepare+confirm | PASS | unit (operation-auth) + toolCancel |
| AUTH-B1 | Book sin selección cliente | PASS | claim-auth integration |
| AUTH-B2 | Slot no ofrecido / oferta caducada | PASS | unit clientSelectedOfferedSlot |
| CLAIM | claimTurn atómico; DONE no→FAILED | PASS | código + remote fix |
| BUDGET | Presupuesto global turno ≤75s | PASS | agent-turn TURN_BUDGET_MS |
| CTX | Sin duplicar user message en history | PASS | agent-turn history logic |
| RECOV | Rondas/error preservan HS/cita | PASS | recoveryReply + confirmed |
| SVC-LOCK | packed-extraction no retarget con HS activa | PASS | packed-extraction guard |
| REMOTE | n8n aislado :5679 path v4 → agent_turn | PASS | n8n lab WF + remote journey |
| BROWSER | Widget saludo→problema→datos→HS | PASS | EVIDENCIA/browser-remote-hs-2026-000009.png |
| A-HS-SIN-CITA | Solicitud sin cita | PASS | remote-full A |
| B-DOS-SVC | Dos servicios / cancel path | PASS | remote-full B (modelo; no inventa PASS de outbox) |
| C-CANCEL-NEG | no confirmo no cancela | PASS | remote-full C |
| A06 | Recordatorio físico invalidado | **NO PROBADO** | hardware no disponible |
| OUTBOX/FCM | Notificación Control real | PARCIAL | dry-run leads; no push prod |
| ROLLBACK | Path v4 distinto + agent_version pin | PASS (código/runbook) | DEPLOY-Y-ROLLBACK.md |
| PROD DEPLOY | Activación en VPS compartido | **NO HECHO** | explícitamente no autorizado |

## Prohibiciones de PASS (cumplidas en runners)

- No PASS solo por HTTP 200 / modelCalled
- No PASS si el recorrido termina solo en disponibilidad sin HS
- No PASS por inventar cobertura
- RESULTS.ok derivado de aserciones; fallos se guardan aunque exit≠0
