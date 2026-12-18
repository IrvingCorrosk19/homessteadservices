# Zero-defect evidence package

DATE: 2026-09-01 America/Panama  
RELEASE CANDIDATE SHA: not frozen (dirty worktree; see certification)  
DEPLOYED: NO  
STATUS: NOT CERTIFIED

Do not treat this folder as proof of CERTIFIED. Several mandatory holdouts were not executed live.

| Id | Topic | Path / note |
| --- | --- | --- |
| 01 | Architecture audit | `docs/AUDIT/HOMESTEAD-CONVERSATIONAL-INTELLIGENCE-FINAL-ARCHITECTURE-AUDIT.md` |
| 02 | Mutation map | `docs/AUDIT/HOMESTEAD-CONVERSATIONAL-MUTATION-MAP.md` |
| 03 | Policy decisions | `docs/AUDIT/HOMESTEAD-CONVERSATIONAL-POLICY-DECISIONS.md` |
| 04 | Root-cause analysis | `docs/AUDIT/ZERO-DEFECT/04-root-cause-analysis.md` |
| 05 | Invariant matrix | `docs/AUDIT/ZERO-DEFECT/05-invariant-matrix.md` |
| 06 | Regression | `scripts/god-level-hardening.ts`, `scripts/test-natural-conversation-engine.mjs` |
| 07–08 | Property / state | `scripts/zero-defect-invariants.ts` |
| 09–11 | Holdout A/B/C | `scripts/god-level-holdout.ts` (B previously operator-tuned) |
| 12 | Holdout D CX | **NOT RUN** (human) |
| 13–14 | Holdout E/F | `scripts/zero-defect-invariants.ts` (gate + DB samples) |
| 15 | Holdout G packed | sample in invariants; full 100-message packed family not isolated |
| 16 | Holdout H 75-turn | **NOT RUN** at required length |
| 17 | Holdout I failure | partial (empty OpenAI, busy lock); full chaos **NOT RUN** |
| 18 | Holdout J concurrency | engine double-inflight busy; live two-tab **NOT RUN** |
| 19–21 | Browser / human sweep | **FAILED ON RC dbb7f1faaca31396684df1bc04dc43e7b23347a3** as NOT RUN. **ROOT CAUSE** of first live catalog turn: validator `STALE_SERVICE_SPEECH` + ops-qa hours on `trabajan`/`atienden` (see `32-final-failure-forensic-analysis.md`). **FIXED IN** dirty worktree (not frozen). **RETEST** Browser catalog `8a775b26` PASS listing services; full desktop/mobile/human sweep still incomplete. |
| 22 | Long conversations | prior engine campaign only |
| 23–25 | Failure / isolation | `npm test` ops/autonomous/session suites |
| 26–27 | DB / outbox deltas | god-level hardening + invariants |
| 28 | Anti-hardcode | greps in natural-conversation engine tests |
| 29 | Git diff | dirty conversational tree; no freeze |
| 30 | Build | recorded in certification after `npm run build` |
| 31 | Dashboard | zero-defect final certification |

Authoritative certification for this gate:

`docs/AUDIT/HOMESTEAD-CONVERSATIONAL-INTELLIGENCE-ZERO-DEFECT-FINAL-CERTIFICATION.md`
