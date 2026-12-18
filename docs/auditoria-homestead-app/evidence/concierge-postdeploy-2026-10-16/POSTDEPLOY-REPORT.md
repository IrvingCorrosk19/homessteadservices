# Concierge n8n — post-deploy verification (2026-10-16)

**Deployed SHA:** `d104ad6`  
**Workflow:** `HOMESTEAD — Concierge Turn Coordinator (prod v2)` `F9TgukdLOqaBRxVz`  
**Engine flag:** `AI_CONCIERGE_ENGINE=n8n` / `remote` (unchanged this session)

## 1) Four historically n8n-pinned conversations (readonly)

| Conv (suffix) | Turn | Status | error_code | n8n exec | Lead / appt |
| --- | --- | --- | --- | --- | --- |
| `74850a07…b2ff` | 1 | **DONE** | — | **9728** | none |
| `212cf225…329f` | 1 | **FAILED** | `webhook_404` | none | none |
| `88ea2c70…2cff` | 1 | **TIMED_OUT** | `turn_timeout` | none | none |
| `a2036274…700f` | 1 | **TIMED_OUT** | `turn_timeout` | none | none |

No pending turns. No confirm-language without persistence (no booking claims on these).  
Failures cluster at activation (~18:53–18:55 PA) during webhook/restart window; one later DONE matched exec 9728.

Evidence: `01-pinned-audit.json`, `02-n8n-execs.txt`

## 2) New public widget conversation (browser)

Path on `https://homestead.lat`:

1. Open chat → greeting  
2. Plumbing leak description → service chip **Plomería** + ask phone  
3. Intermediate context (apartment / started last night) → still asks phone (context retained: Plomería chip)

Backend correlation (all `engine=n8n`, `ok=true`, remote exec ids):

| at (UTC) | exec | status |
| --- | --- | --- |
| 00:23:34 | **9737** | DONE |
| 00:24:04 | **9738** | DONE |
| 00:24:16 | **9739** | DONE |
| 00:24:17 | **9740** | DONE |
| 00:24:41 | **9741** | DONE |

n8n WF successes after browser window: 9737–9741. No local fallback indicated (`resEngine=n8n`).

Evidence: `04-widget-plumbing-phone-ask.png`, `05-widget-context-resume.png`, `06-browser-turn-engines.txt`, `03-browser-correlate.txt`

## 3) Create / book / cancel isolation

**Pending — not executed.**  
`isTestHandoff` (phones `60001111`/`60000000`, `TEST-HS-E2E`, `utm.hs_test=1`) marks `is_test` and skips Control Push / some reminders, but **appointments still occupy real slot uniqueness** (`createAppointment` does not exclude `is_test`). No safer prod isolation without flipping global dry-run. Manual path for operator below.

## 4) Errors / outbox since activation

**Concierge turns:** `webhook_404` ×1, `turn_timeout` ×2 (early window); browser path clean DONE×5.

**Outbox (since 2026-10-16T18:00Z):**

| Channel | Status | Meaning |
| --- | --- | --- |
| `automation_outbox` | DELIVERED ×1 | Event created + dispatch path marked delivered (≠ physical) |
| `control_push_outbox` | DELIVERED ×1 `new_request`, ×1 `appointment_reminder` | n8n/FCM **accept** path (≠ A06 physical) |

**A06 physical:** NOT TESTED this session.

## 5) Git remote

Branch `feat/concierge-n8n-renewal` published at `d104ad6` (secret scan clean for private keys). No merge to `main`. `11fcca3` left unidentified.
