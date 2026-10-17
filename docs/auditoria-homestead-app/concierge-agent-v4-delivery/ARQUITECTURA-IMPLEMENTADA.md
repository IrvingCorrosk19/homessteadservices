# ARQUITECTURA IMPLEMENTADA — v4

## Decisión (no es un ciclo de tools dentro de n8n)

El ciclo **modelo ↔ herramientas** vive en el backend (`runConciergeAgentTurn`).
n8n solo coordina: webhook → `POST /api/internal/concierge/agent_turn` → ack.

**Por qué:** autoridad, permisos, claim atómico de turno, cancel auth, slot evidence y SQLite
deben ejecutarse en el mismo proceso que ya posee las tools. Duplicar el loop en n8n
añadiría latencia y dos fuentes de verdad sin beneficio de seguridad.

```
Widget → /api/concierge/chat
      → pin engine=n8n + agent_version (v2|v4)
      → runConciergeN8nTurn (createTurn, add user msg)
           ├ local:  runConciergeAgentTurn (OpenAI tools loop)
           └ remote: webhook path según agent_version
                      v4 → homestead-concierge-turn-v4
                      v2 → homestead-concierge-turn
                      → POST /api/internal/concierge/agent_turn
                      → claimTurn atómico → model/tools → finalize_turn DONE
      → poll / return session cards from DB state
```

## Roles

| Pieza | Responsabilidad |
|-------|-----------------|
| Modelo (gpt-4o) | Interpretar, redactar, proponer tools |
| Backend tools | Autoridad, permisos, persistencia, idempotencia |
| n8n | Coordinar entrada/timeout/ack (no planificar conversación) |
| SQLite | Memoria y resultados |

## Autorización (servidor)

- `reconcile_request`: solo folios visibles a la conversación; denegación opaca.
- Cancel: `PendingCancelAuth` (conv + acción + target + turn + version + TTL + single-use). El modelo no autoriza con booleanos.
- Book/reschedule: evidencia de selección de slot ofrecido / señal de reprogramación del cliente.

## Límites del ciclo

- Máx. 5 rondas tool.
- Timeout por llamada al modelo ≤25s; **presupuesto global del turno** ≤75s (bajo el techo ~90s del WF).
- `claimTurn` atómico; replay de DONE; busy espera/reconcilia; no degradar DONE→FAILED.
- Sin SQL/URL arbitrarias desde el modelo.
- Fallo / rondas agotadas → recovery concreto (preserva HS/cita confirmados).
- Mensaje de usuario no se duplica en el historial del modelo.

## Compatibilidad n8n

- Prod: 2.3.6. Lab aislado: puerto distinto (p.ej. 5679), **no** el n8n compartido del VPS.
- WF v4 canary: `n8n/homestead-n8n-concierge-agent-turn-v4-canary.json`.
- Certificación remota aislada con modelo real: ver evidencia de la corrida.
