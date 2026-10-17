# RESUMEN EJECUTIVO — Concierge Agent v4.1

## Estado

Implementación del ciclo real **modelo ↔ herramientas en backend**, coordinado por n8n.
**No autorizado para producción.** No se desplegó al VPS compartido.

## Bloqueos de la revisión corregidos

1. Reconcile con autorización por conversación (denegación opaca).
2. Cancelación con `PendingCancelAuth` (TTL, single-use, target, turno); negaciones no autorizan.
3. Book/reschedule con evidencia de selección/autorización del cliente.
4. `claimTurn` atómico + presupuesto global + no degradar DONE.
5. Sin duplicar mensaje de usuario; recovery concreto; servicio locked con HS.
6. Runners honestos (`RESULTS.ok` = aserciones).
7. n8n aislado (:5679) path `homestead-concierge-turn-v4` (lab/canary).
8. Deploy/rollback: path distinto + `agent_version` pin (v2|v4).

## Evidencia clave

- Remote journey PASS → `HS-2026-000006` (API vía n8n lab).
- Browser PASS → `HS-2026-000009` (widget).
- Auth unit + integration PASS.
- A06 físico: **NO PROBADO**.

## Pendientes reales (no aprobados)

- Deploy/activación en n8n prod 2.3.6 del VPS.
- Outbox/FCM/Control con leads no dry-run.
- A06 recordatorio físico.
- Recorrido completo reserva→reprogramación→cancelación→invalidación de reminder en un solo hilo browser (parcial: HS+cancel negatives vía API).
