# Homestead Concierge n8n — go-live

**Base:** `d104ad6` + Switch V3.2 workflow.  
**Status:** **LIVE** — `AI_CONCIERGE_ENGINE=n8n` (remote). Already flipped; do not re-activate.  
**Resume verify (2026-10-16):** SSH `:2222` OK · backup `/opt/backups/concierge-n8n-pre-20261016-191825` · `$vars` + Header Auth + webhook 403 OK. Evidence: `docs/auditoria-homestead-app/evidence/concierge-resume-2026-10-16/RESUME-STATUS.md`.  
**A06 physical:** non-blocking pending on operator checklist (does not block Concierge prep).

---

## Verified (production)

| Item | Result |
| --- | --- |
| SSH `homestead-vps` `:2222` | OK — `~/.ssh/homestead_vps_nopass` |
| Phase 0 backup | OK — `/opt/backups/concierge-n8n-pre-20261016-183705` (+ control backup at flip) |
| n8n `2.3.6` `$vars` | `HOMESTEAD_INTERNAL_BASE=http://homestead_web:3000` **PRESENT** |
| Header Auth credential | **Homestead Concierge Internal** (`hsconciergeinternal01`) |
| Secret in `$vars` | **ABSENT_OK** (credential only) |
| Workflow | `HOMESTEAD — Concierge Turn Coordinator (prod v2)` active (`F9TgukdLOqaBRxVz`) |
| Webhook | `POST /webhook/homestead-concierge-turn` — unauth **403**, auth OK |
| App engine | `AI_CONCIERGE_ENGINE=n8n`, `AI_CONCIERGE_N8N_MODE=remote` |
| Health | loopback + `https://homestead.lat` **200** |
| E2E chat | `ok=true` `engine=n8n` `status=DONE` (n8n exec success) |
| Nightly backup cron | Installed (`homestead-production-backup`) |

### SSH

```bash
ssh -o BatchMode=yes homestead-vps "echo SSH_KEY_OK"
```

---

## Secrets & auth model

| Item | Store | Notes |
| --- | --- | --- |
| `HOMESTEAD_INTERNAL_BASE` | n8n Variable `$vars` | `http://homestead_web:3000` |
| `CONCIERGE_INTERNAL_SECRET` | Homestead `.env` + n8n **httpHeaderAuth** credential | Header: `x-homestead-internal-secret` |
| Inbound webhook | Webhook `authentication: headerAuth` | |
| Outbound tools | HTTP Request `httpHeaderAuth` | Same credential |
| Webhook URL (Homestead) | `N8N_CONCIERGE_TURN_WEBHOOK_URL=http://n8n:5678/webhook/homestead-concierge-turn` | Private `n8n_net` |

Rebuild workflow JSON:

```bash
node scripts/build-concierge-n8n-prod-workflow.mjs
```

**Note:** Switch node must be **typeVersion 3.2** (expression, 14 outputs). Switch V1 only allows outputs 0–3 and breaks `ASK_MISSING`.

---

## Rollback

```bash
CONFIRM=YES sh deploy/vps/rollback-concierge-n8n-engine.sh
```

| Conversation class | After flag → `legacy` |
| --- | --- |
| **New** chats | Use **legacy** |
| Already pinned **legacy** | Stay legacy |
| Already pinned **n8n** | **Stay on n8n** — keep workflow + `/api/internal/concierge/*` available |

Do **not** restore old SQLite over live data to “rollback”.

---

## n8n outage procedure

Remote mode **never** falls back silently to the in-process coordinator.

1. Preserve turns / SQLite rows.  
2. User sees recoverable copy; `engine` stays `n8n` for pinned chats.  
3. Do not flip mid-incident for pinned n8n threads.  
4. `sh deploy/vps/reconcile-concierge-n8n-outage.sh`  
5. Restore n8n health; ask users to resend last message.

---

## Operator helpers on VPS

```bash
sh deploy/vps/verify-n8n-vars-readonly.sh
sh deploy/vps/preflight-concierge-n8n.sh
sh deploy/vps/backup-before-concierge-n8n.sh
# Full re-activate (idempotent-ish): deploy/vps/activate-concierge-n8n-go-live.sh
```

---

## Pendings

1. **A06 physical** — non-blocking (operator checklist).
2. **`11fcca3` on master** — not present in this clone/`origin/main` (`545c6e7`); Concierge n8n lives on `feat/concierge-n8n-renewal` @ `d104ad6` (35 commits ahead of `origin/main`). Do not assume master has these changes.
