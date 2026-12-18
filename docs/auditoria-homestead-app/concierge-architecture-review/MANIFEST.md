# MANIFEST — Paquete de revisión Concierge

| Campo | Valor |
|-------|--------|
| Fecha paquete | 2026-10-17 |
| Entorno auditado | Producción VPS Homestead (`homestead_web` + `n8n_n8n` 2.3.6) |
| Repo HEAD local | `da16411fdba9a6fef9eaa0b2dd3f550f31f18ede` (`feat/concierge-n8n-renewal`) |
| Working tree | sucio (ver CONTEXTO-REAL.md) |
| Imagen web Created | `2026-10-17T07:48:10.660Z` (SHA git **no** en env) |
| Workflow prod | `CAxj8CqpOL01WC9L` updated `2026-10-17 02:29:15-05` |
| Modo | solo lectura; sin deploy; sin secretos; PII redactada |
| ZIP | `concierge-architecture-review-sanitized.zip` (hermano de esta carpeta) |

---

## Documentos

| Archivo | Origen / contenido |
|---------|-------------------|
| `CONTEXTO-REAL.md` | git local + printenv/inspect VPS 2026-10-17 |
| `ARQUITECTURA.md` | código + topología Docker observada |
| `IA-Y-PROMPTS.md` | flags, engine, compose, legacy prompts |
| `FLUJO-N8N.md` | export WF + node summary |
| `MEMORIA-Y-DATOS.md` | esquemas TS + estado 141 sanitizado |
| `OPERACIONES.md` | business-tools + outbox/push |
| `TRAZA-CASO-141.md` | messages + concierge_turns read-only |
| `HALLAZGOS.md` | hechos / defectos / hipótesis / gaps / recs |
| `MANIFEST.md` | este archivo |
| `evidence/hs-2026-000141-sanitized.json` | traza compacta |
| `evidence/README.txt` | nota |

---

## Workflows/

| Archivo | Origen |
|---------|--------|
| `prod-active-CAxj8CqpOL01WC9L-sanitized.json` | `n8n_postgres.workflow_entity` vía `readonly-export-wf.py` (creds scrubbed) |
| `repo-homestead-n8n-concierge-turn.prod.json` | copia de `n8n/homestead-n8n-concierge-turn.prod.json` |
| `repo-homestead-n8n-concierge-turn.json` | copia de `n8n/homestead-n8n-concierge-turn.json` |

---

## codigo/ (copias del working tree local)

Ver `codigo/FILE-HASHES.txt` para rutas y sha256 parcial.

Incluye como mínimo:

- `src/lib/concierge-engine.ts`, `concierge-store.ts`, `concierge-tools.ts`, `concierge-flags.ts`, `concierge-knowledge.ts`, …
- `src/lib/concierge/n8n-coordinator.ts`, `business-tools.ts`, `turn-store.ts`, `compose-conversational-ask.ts`, …
- Rutas `api/concierge/chat`, `photo`, `turn/[turnId]`, `internal/concierge/[action]`
- Widget `ConciergeWidget.tsx`, `ConciergeMount.tsx`
- `service-requests.ts`, `service-request-cancellation.ts`, `control-push.ts`, `automation-outbox.ts`, `revenue-store.ts`
- Ejemplos env deploy (sin secretos reales)

**No incluido:** `node_modules`, `.next`, DB productiva, fotos cliente, `.env`, logs crudos, tokens.

---

## Scripts de captura (en repo, no necesariamente en ZIP)

- `deploy/vps/readonly-concierge-status.sh`
- `deploy/vps/readonly-export-wf.py`
- `deploy/vps/readonly-inspect-hs141.py`
- `deploy/vps/readonly-turns-hs141-host.py`
