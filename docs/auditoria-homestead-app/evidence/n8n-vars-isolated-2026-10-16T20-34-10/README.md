# Isolated $vars probe

Runtime resolve: **FAIL/RETRY**

If FAIL with 404, restart isolated n8n so it reloads variables + webhooks, then re-run:
`node scripts/verify-n8n-vars-isolated.mjs`

Shared VPS 2.3.6: `sh deploy/vps/verify-n8n-vars-readonly.sh` (credentials via SSH; no secret print).
