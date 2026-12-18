# ARQUITECTURA — Recorrido real del Concierge

## Diagrama (producción actual)

```mermaid
sequenceDiagram
  participant W as Widget (browser)
  participant API as homestead_web<br/>/api/concierge/chat
  participant TS as turn-store + SQLite
  participant N8 as n8n WF<br/>CAxj8CqpOL01WC9L
  participant INT as /api/internal/concierge/*
  participant BT as business-tools
  participant DB as SQLite<br/>service_requests / appointments
  participant OB as automation_outbox<br/>+ control_push_outbox
  participant FCM as FCM → Control APK

  W->>API: POST message (+ cookie hs_cid)
  API->>TS: createTurn, pin engine=n8n
  API->>N8: POST webhook (turnId, conversationId)<br/>header x-homestead-internal-secret
  N8->>INT: interpret → route_decision → tools
  INT->>BT: dispatchBusinessTool
  BT->>DB: state / upsert / book / cancel
  BT-->>INT: ToolResultEnvelope (HTTP 200 ok:true|false)
  N8->>INT: finalize_turn (reply_json)
  INT->>TS: status=DONE
  API-->>W: poll/wait reply (timeout 45s)
  Note over DB,OB: On real upsert: enqueue outbox
  OB->>FCM: worker drain → push DELIVERED ≠ APK UI seen
```

```text
[Widget] ConciergeWidget.tsx
    |  cookie hs_cid, conversationId body fallback
    v
[/api/concierge/chat]  origin check, rate limit
    |  resolveAndPinConversationEngine(conciergeEngine())
    |-- engine=legacy --> conciergeTurn()  [OpenAI tools loop]
    |-- engine=n8n ----> runConciergeN8nTurn()
            |
            |-- N8N_MODE=local  --> runLocalCoordinator() in-process tools
            |-- N8N_MODE=remote --> webhook n8n --> HTTP tools --> finalize_turn
            v
[SQLite] concierge_* + service_requests + revenue_appointments
            |
            +--> automation_outbox (Telegram/ops hooks)
            +--> control_push_outbox (FCM tokens)
```

---

## 1. Widget → API

- UI: `src/components/concierge/ConciergeWidget.tsx` + `ConciergeMount.tsx`.
- Persistencia de sesión: cookie httpOnly `hs_cid` + `conversationId` en body (mitiga pérdida de cookie Secure).
- Eventos especiales: `NEW_CONVERSATION`, `CHAT_STARTED`, `CONTEXT_STARTED` (imagen web), luego mensajes normales.
- Foto: `/api/concierge/photo` (fuera del camino n8n de texto; enlaza a conversación/lead).

---

## 2. Coordinador

**Comprobado:** con `AI_CONCIERGE_ENGINE=n8n` + `AI_CONCIERGE_N8N_MODE=remote`:

1. `createTurn` escribe `concierge_turns` (idempotency_key ~2s bucket).
2. `addMessage(user)`.
3. `POST` al webhook n8n con `{ turnId, conversationId, messageId, hasText, textLength }` — **sin** reenviar el texto completo al webhook (el texto vive en el turn row; internal API lo reinyecta).
4. Backend hace busy-wait hasta `DONE` / timeout (`AI_CONCIERGE_TURN_TIMEOUT_MS`, cap fetch 25s + poll).
5. n8n orquesta HTTP a `/api/internal/concierge/{action}` autenticado.

**n8n no ejecuta el modelo.** Orquesta una máquina de estados: interpret → route_decision → switch(nextAction) → tool(s) → compose_ask / reply code → finalize_turn → Ack webhook.

---

## 3. Contenedores, redes, auth

| Hop | Auth | Red |
|-----|------|-----|
| Browser → `homestead_web:3000` | cookie + same-origin | público / reverse proxy |
| `homestead_web` → `n8n:5678/webhook/...` | header `x-homestead-internal-secret` (Header Auth n8n) | Docker privada |
| n8n → `homestead_web:3000/api/internal/concierge/*` | mismo secret (credencial HTTP Header Auth) | Docker privada |
| Outbox → FCM / Telegram | credenciales de servicio aparte | workers en web |

Secretos: **no** documentados aquí. Ejemplo de forma: `deploy/vps/env.concierge-n8n.production.example`.

---

## 4. Persistencia

| Entidad | Tablas / campos clave |
|----------|------------------------|
| Conversación | `concierge_conversations` (`state_json`, `engine`, `state_version`, `lead_public_id`, `dry_run`, `ip_hash`) |
| Mensajes | `concierge_messages` |
| Turnos | `concierge_turns` (status, user_text, reply_json, idempotency_key) |
| Fotos | `concierge_photos` (+ files bajo data/concierge) |
| Solicitud | `service_requests` (`public_id` HS-YYYY-…, status, service, facts_json, …) |
| Citas | revenue / appointments (`revenue_appointments` vía revenue-store) |
| Outbox ops | `automation_outbox` |
| Push Control | `control_push_outbox`, `control_push_devices` |

Aislamiento de clientes: conversación por UUID + cookie; tools internos fuerzan `conversationId` del turn; no se acepta conversationId ajeno sin secret.

---

## 5. Timeouts, reintentos, locks, idempotencia

| Mecanismo | Comportamiento |
|-----------|----------------|
| Turn timeout | 45s default; status `TIMED_OUT` |
| Webhook fetch | AbortSignal ≤ 25s |
| Poll | 400ms hasta deadline |
| Idempotencia turn | UNIQUE parcial `idempotency_key` |
| Supersede | `shouldAcceptTurnResult` / state_version |
| SQLite locks | comentario explícito: no mantener txn abierta durante red/IA |
| Processing flag | legacy path; n8n usa turns |
| Outbox | status PENDING→DELIVERED/FAILED, `idempotency_key` por evento |
| Tool HTTP | n8n `neverError: true`; backend tools devuelven HTTP 200 con `ok:false` |

---

## 6. Fallos

| Falla | Respuesta al usuario | Efecto datos |
|-------|----------------------|--------------|
| n8n unreachable / misconfigured | fallback “No pude completar… coordinador” | turn FAILED; mensajes previos intactos |
| Tool `ok:false` | rama Code/compose_ask según switch | no aborta ejecución n8n completa |
| Timeout | “n8n no finalizó…” | turn TIMED_OUT |
| OpenAI (solo path legacy o tools que llamen modelo) | depende de guards legacy | n/a en path remoto típico |
| Upsert dry-run | dryLead true, sin HS real | aislado |

**Comprobado en caso 141:** todos los turns recientes `status=DONE`; outbox `DELIVERED` ~1s después de crear HS.

---

## 7. Componentes compartidos

- **n8n + Postgres:** plataforma compartida (otros WF: Control Push, Content, etc. — no modificados por este flujo según docs de go-live).
- **SQLite Homestead:** mismo archivo para Concierge, Control, Content, automation.
- **FCM / Control APK:** outbox `control.push.new_request` al crear solicitud.

---

## 8. Qué NO es “IA participó”

`engine: "n8n"` en la respuesta JSON significa motor de coordinación n8n, **no** que OpenAI haya generado el texto. En el path productivo de tools (`interpret`, `route_decision`, `compose_ask`) el código marca `modelCalled: false` / `usedModel: false`. Ver `IA-Y-PROMPTS.md`.
