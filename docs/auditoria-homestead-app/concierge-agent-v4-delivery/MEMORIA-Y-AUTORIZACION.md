# MEMORIA Y AUTORIZACIÓN — v4.1

## Reconcile

`toolReconcileRequest(conversationId, publicId)` exige pertenencia:
- `service_requests.conversation_id === conversationId`, o
- `activeLeadId` / parked / known / lastCancelled en estado de esa conversación.

Denegación opaca (`not_authorized`) — no revela existencia.

## Cancelación

`PendingCancelAuth` en `facts.pendingCancelAuth` (JSON):
- action, targetId, conversationId, preparedTurnId, stateVersion, expiresAt, tokenHash, consumedAt

Flujo:
1. `prepare_cancel` → crea auth + prompt al cliente (confirm=false).
2. Turno posterior: cliente afirma → `confirm_cancel` → `verifyCancelConfirmation` + consumo único.
3. Mismo turno prepare+confirm → rechazo `same_turn_prepare_confirm`.
4. El booleano del modelo **no** autoriza; el texto del cliente sí (con reglas anti-negación).

## Reserva / reprogramación

- Book: `clientSelectedOfferedSlot` + oferta no caducada (`lastAvailabilityAt` TTL 30m).
- Reschedule: señal de reprogramación del cliente o selección sobre oferta; sin cita activa → fail.

## Turn claim

`claimTurn`: UPDATE atómico ACCEPTED/PERSISTING → INTERPRETING.
- DONE+reply → replay idempotente
- busy → espera/reconcilia, no re-ejecuta tools
- `updateTurn` no degrada DONE→FAILED/TIMED_OUT

## Servicio locked

Con `activeLeadId` real, `applyPackedExtraction` no cambia el oficio silenciosamente.
