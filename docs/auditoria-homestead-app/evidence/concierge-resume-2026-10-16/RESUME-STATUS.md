# Concierge n8n renewal — resume status (2026-10-16 ~19:18 PA)

## SSH

| Item | Result |
| --- | --- |
| Host | `164.68.99.83` / alias `homestead-vps` |
| Port | `2222` |
| Key | `~/.ssh/homestead_vps_nopass` (BatchMode OK) |
| Other keys preserved | `homestead_vps` (+ `.pub`) still present |

## Repo vs remotes

| Ref | Result |
| --- | --- |
| Local branch | `feat/concierge-n8n-renewal` @ `d104ad6` |
| Contains `f931c53` | yes |
| Contains `d104ad6` | yes (HEAD) |
| `11fcca3` | **not found** in local objects, `origin/main`, or remotes |
| `origin/main` tip | `545c6e7` — **does not** contain Concierge n8n coordinator (`src/lib/concierge/n8n-coordinator.ts` absent) |
| Ahead of `origin/main` | **35 commits** on this branch |

## Deployed vs prepared

| Layer | Version |
| --- | --- |
| Prepared (branch tip) | `d104ad6` |
| Deployed (`/opt/apps/homestead/DEPLOYED_SHA`) | `d104ad6` |
| Container markers | `n8n-coordinator.ts` + `business-tools.ts` present |
| Runtime engine flag | **`AI_CONCIERGE_ENGINE=n8n`** + `AI_CONCIERGE_N8N_MODE=remote` (already flipped; this resume did **not** re-activate) |

## Verifications (this resume)

| Check | Result |
| --- | --- |
| `homestead_web` | healthy |
| `n8n_n8n` | healthy · image `n8nio/n8n:2.3.6` |
| Web ↔ n8n TCP | OK both directions |
| `$vars` `HOMESTEAD_INTERNAL_BASE` | PRESENT |
| Secret in `$vars` | ABSENT_OK (credential) |
| Header Auth cred | `Homestead Concierge Internal` (`hsconciergeinternal01`) PRESENT |
| Workflow | `HOMESTEAD — Concierge Turn Coordinator (prod v2)` `F9TgukdLOqaBRxVz` **active** · `$vars` yes · Switch **3.2** yes |
| Webhook unauth | **403** |
| Other Homestead WFs | Content Studio / Control Push / Telegram left active (untouched) |
| Phase-0 backup (prior) | `/opt/backups/concierge-n8n-pre-20261016-183705` integrity ok |
| Fresh checkpoint backup | `/opt/backups/concierge-n8n-pre-20261016-191825` SQLITE_INTEGRITY ok |
| Nightly cron | `homestead-production-backup` installed |
| Engine pins | `engine` col present — `n8n=4`, empty/unset=`16` |

## Activation plan confirmation (design)

1. Deploy code with `AI_CONCIERGE_ENGINE=legacy` first → done historically; current flag is **n8n**.
2. Import/bind Concierge workflow + Header Auth → done / active.
3. Flip `AI_CONCIERGE_ENGINE=n8n` → **already applied** in `deploy/vps/.env` + container.
4. New conversations → n8n; existing pins stay on their engine column.
5. Rollback = `CONFIRM=YES sh deploy/vps/rollback-concierge-n8n-engine.sh` (legacy for **new** chats; pinned n8n keep n8n + workflow).

## Pendings called out by operator this session

- **Do not activate production** — engine already `n8n`; no further flip performed.
- **A06 physical** — treated as non-blocking pending for operator checklist (separate evidence may exist under `a06-push-live-2026-10-16/`).
