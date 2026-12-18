# Evidence manifest — conversational intelligence god-level addendum

DATE: 2026-09-01  
STATUS: NOT CERTIFIED  
DEPLOYED: NO

| Artifact | Path |
| --- | --- |
| Architecture audit (prior) | `docs/AUDIT/HOMESTEAD-CONVERSATIONAL-INTELLIGENCE-FINAL-ARCHITECTURE-AUDIT.md` |
| Mutation map | `docs/AUDIT/HOMESTEAD-CONVERSATIONAL-MUTATION-MAP.md` |
| Firewall module | `src/lib/concierge/conversation-action-gate.ts` |
| Hardening + DB-delta tests | `scripts/god-level-hardening.ts` |
| Holdout A/B/C | `scripts/god-level-holdout.ts` |
| Blind set | `scripts/natural-conversation-blind.ts` |
| Packed/intent pack | `scripts/natural-conversation-intent-pack.ts` |
| Cancel-ref paraphrases | `scripts/cancel-ref-paraphrases.ts` |
| Historical human-like cert | `docs/AUDIT/HOMESTEAD-NATURAL-CONVERSATION-HUMAN-LIKE-CERTIFICATION.md` |
| Historical final cert | `docs/AUDIT/HOMESTEAD-CONVERSATIONAL-INTELLIGENCE-FINAL-CERTIFICATION.md` |
| **Authoritative cert (this phase)** | `docs/AUDIT/HOMESTEAD-CONVERSATIONAL-INTELLIGENCE-GOD-LEVEL-FINAL-CERTIFICATION.md` |
| Browser transcripts | **not produced** |
| DB-correlated browser cases | **not produced** |
| Mobile 390×844 | **not produced** |

Holdout generation: paraphrases authored in the holdout test file after the firewall module existed; batch B originally failed on `mandame un tecnico` and `VISIT_REQUEST` was generalized (imperative `manda`). That batch is therefore not a clean frozen holdout under §206.

Anti-cheating: production greps in `scripts/test-natural-conversation-engine.mjs` and hardening script.
