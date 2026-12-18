# MEMORIA Y DATOS — Esquema y semántica (sin PII)

## 1. Esquema relevante (comprobado en código + VPS)

### Conversación

```sql
concierge_conversations (
  id TEXT PK,
  created_at, updated_at,
  state_json TEXT,          -- ConversationState
  summary TEXT,
  lead_public_id TEXT,
  dry_run INTEGER,
  utm_json, ip_hash,
  processing INTEGER,
  outcome TEXT,             -- migrate add
  engine TEXT,              -- pin legacy|n8n
  state_version INTEGER
)
```

### Mensajes / turns / fotos / usage

```sql
concierge_messages (id, conversation_id, role, body, created_at)
concierge_turns (
  turn_id PK, conversation_id, message_id, engine, status,
  state_version, user_text, reply_json, error_code,
  idempotency_key UNIQUE WHERE != '',
  created_at, updated_at, completed_at
)
concierge_photos (…, lead_id)
concierge_events, concierge_usage, concierge_intelligence
```

### Solicitudes y outbox

```sql
service_requests (public_id UNIQUE, status, name, phone, …, service, message,
                  photos_json, facts_json, utm_json, is_test, …)
automation_outbox (event_type, status, correlation_id, idempotency_key, …)
control_push_outbox (event_type, status, correlation_id, …)
control_push_devices (token hashes, subject_id, env, revoked_at)
```

Citas: motor revenue (`revenue_appointments` / helpers en `revenue-store.ts`, `appointment-*` concierge).

Migraciones: embebidas en `getHomesteadDb()` / `ensureConciergeTurnTables()` — no hay carpeta SQL única; el esquema “vive” en TypeScript.

---

## 2. Qué hechos se guardan (`state_json`)

Campos de primer nivel habituales (ver `ConversationState` en `concierge-store.ts`):

- Identidad: `name`, `phone`, `contactStatus` (`VALID`/…)
- Necesidad: `primaryService` / `service`, `problem`, `propertyType`
- Ubicación: `location` (zona/barrio — **no** dirección precisa obligatoria)
- Agenda: `preferredDate`, `preferredTime`, `offeredSlots[]`, `appointmentId`, `awaitingSlotSelection`
- Folio: `activeLeadId`
- `facts` (mapa string): `lastUserText`, `turnAckFacts`, `lastAskBranch`, `lastAskedField`, `contactAskCount`, `contactDeferred`, `pendingConfirmation`, `problemLocation`, `requestFolioShown`, parked second-service, etc.

Caso 141 (sanitizado, estado final observado):

- `contactStatus=VALID`, `hasPhone=true`, `hasName=false`
- `location` truncado a zona San Miguelito
- `primaryService=plumbing`, `problem` = lavamanos
- `activeLeadId=HS-2026-000141`
- `preferredDate/Time` vacíos, `offeredSlotCount=0`, `pendingConfirmation` vacío

---

## 3. Recuperación por turno

1. Cargar conversación por id (cookie/body).
2. `interpret` relee state, aplica `applyPackedExtraction(text)`.
3. `route_decision` vuelve a leer state + intent.
4. Tools mutan con `touchConversation`.
5. `compose_ask` lee state + `lastUserText` / ack facts.
6. `finalize_turn` serializa snapshot de sesión en `reply_json`.

No hay vector store ni embedding memory en este path.

---

## 4. Correcciones

- Teléfono: `classifyPhone` / `toolSaveFacts`; correcciones por nuevo número válido.
- Servicio: con `activeLeadId` + servicio previo, interpret **bloquea** cambio silencioso de servicio (`business-tools` interpret).
- Ubicación/problema: overwrite por extracción packed / save_facts.
- Ack de hechos nuevos: `detectNewFactsForAck` → `turnAckFacts` (se limpia tras compose).

---

## 5. Solicitudes y citas activas

- Solicitud activa en conversación: `state.activeLeadId` ↔ `service_requests.public_id`.
- Cita: `state.appointmentId` + filas revenue; `offeredSlots` son ofertas efímeras (se limpian si expiran vía transaction helpers).
- Confirmaciones pendientes: `facts.pendingConfirmation` ∈ {`CANCEL_REQUEST`, `CANCEL_APPOINTMENT`, `CANCEL_ALL`, `SECOND_SERVICE_CHOICE`, …}.

Fecha/hora preferida: campos `preferredDate` / `preferredTime`. **Comprobado en 141:** mensajes “manana” / “3 de la atre” **no** rellenaron estos campos ni dispararon `CHECK_AVAILABILITY` (`nextAction=ASK_MISSING`).

---

## 6. Evitar mezclar clientes

- UUID de conversación + cookie httpOnly.
- Internal API: si hay `turnId`, se fuerza `conversationId` del turn; mismatch → 403.
- Rate limit por `ip_hash` y por conversation.
- Lead creation usa estado de esa conversación solamente.
- Fotos atadas a `conversation_id` / `lead_id`.

---

## 7. Qué significa “aprendizaje”

| Implementado | Solo propuesta / parcial |
|--------------|---------------------------|
| Persistencia de hechos en `state_json` y a veces `facts_json` del HS | Aprendizaje cross-cliente o fine-tune |
| `concierge_intelligence` / `supervised-improvement` incidents (tabla/código) | Auto-mejora online del modelo |
| Playbooks y ops-qa estáticos | Memoria semántica a largo plazo |
| Ack de hechos en el mismo hilo | “El bot recuerda barrios de otros usuarios” — **no** |

---

## 8. Caso 141 — vínculo conversación↔HS

- Conversación: `f3c7f89e-66b6-4ec8-95af-85113450961b`
- `service_requests.conversation_id` en snapshot inspect: `null` (**comprobado** en script sanitizado) — el vínculo operativo vive en `state.activeLeadId` / `lead_public_id`, no necesariamente en la FK del SR.
- Engine conversación: `n8n`
