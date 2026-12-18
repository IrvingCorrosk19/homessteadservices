# Resultados dirigidos — candidato `eef0bfb`

## Separación de capas

| Capa | Qué cubre |
|------|-----------|
| **functions+DB (tsx)** | cancel-once, cancel-deny (tool), conversationId, folio ajeno, pines, rollback pin |
| **HTTP+DB (fetch)** | cancel-deny “no”, booking coherence HS077 (no es navegador) |
| **Imagen Docker** | packaging scan + health aislado `:3099` |
| **Navegador** | no repetido en este cierre (no afectado por unblock) |
| **Receptor simulado** | no requerido para unblock; push queda en `PENDIENTES-PUSH-REAL.md` |

## A) Cancelación

| Caso | Capa | Resultado | Evidencia |
|------|------|----------|-----------|
| Prepare + primer “sí” cancela cita una vez; card sin when; request abierta | functions+DB | **PASS** | `verify-cancel-single-confirm.json` |
| Cancel solicitud completa una confirmación | functions+DB | **PASS** | idem (B_si_cancels_request) |
| Negativa “no” no cancela (HTTP) | HTTP+DB | **PASS** | `verify-cancel-deny-http.json` |
| **HTTP cancel-scopes en imagen candidata** | **imagen `535037c7…` + mock notify** | **PASS** | `verify-api-cancel-scopes.json` + `.IMAGE.txt` + `.image.log` |

### Corrección del test (no del agente)

El fallo previo **no** fue flake: el test pedía `2:00 p. m.` porque `/2:00/` matcheaba dentro de `12:00 p. m.`, y el agente rechazó correctamente un horario no ofrecido.

Fix en `scripts/verify-api-cancel-scopes.mjs`: parsea slots ofrecidos (formato largo y `lunes, 19 oct, 8:00 a. m.`), elige el primero, ecoa día+hora inequívocos. Run aislado: contenedor `homestead_web_candidate_eef0bfb`, `ENGINE=legacy`, notificaciones → mock `:8799`, DATA_DIR vacío. Slot elegido `2026-10-18 08:00` → cita → cancel solo visita → request `NEW` → card `open` sin `when` → cancel request B **PASS**.

## B) Identidad / vinculación

| Caso | Resultado | Evidencia |
|------|-----------|-----------|
| `service_requests.conversation_id` = chat id | **PASS** | `verify-conversationid-link.json` |
| Owner reconcile propio | **PASS** | `verify-foreign-folio-auth.json` |
| Folio ajeno → `not_authorized` opaco | **PASS** | idem |

## C) Coherencia de reserva

| Caso | Resultado | Evidencia |
|------|-----------|-----------|
| Problema → datos → reserva; zona sin rebook; El Cangrejo/apto 8; 1 cita; reply/card/DB | **PASS** | `verify-booking-coherence-hs077.json` |
| Separación geo vs “en la cocina/baño” | **Reutilizado PASS** | `b47f034` / `location-integrity-SHA.txt` (no tocado por `eef0bfb`) |

## D) Empaquetado / imagen

| Caso | Resultado | Evidencia |
|------|-----------|-----------|
| Build limpio OVERLAYS=none | OK | `vps-build-…/OVERLAYS.txt`, `IMAGEN.json` |
| Markers en imagen (supervised, import) | OK | `packaging-scan.txt` |
| Sin .env / sqlite cliente / evidence / inject | OK | `packaging-scan.txt` |
| Health aislado datos vacíos | **200** | `ISOLATED_HEALTH.txt` (reconfirmado) |
| Inject activo al terminar | **no** | cleared / absent |

**Imagen vs local:** cancel-scopes A/B se re-ejecutó **dentro de la imagen candidata** (loopback `:3000`, mock notify). Booking coherence / deny HTTP previos siguen siendo tip `eef0bfb` en Next local; no se repitió la batería completa.

## E) Transición / rollback (aislado)

| Caso | Resultado | Evidencia |
|------|-----------|-----------|
| Fresh → n8n + v4; no flip; prior-work → legacy | **PASS** | `verify-agent-version-pin.json` |
| Desired v2 no reescribe pin v4 | **PASS** | `verify-rollback-agent-version.json` |

Ver `CONVERSATION-TRANSITION.md` y `PLAN-ROLLBACK.md`.
