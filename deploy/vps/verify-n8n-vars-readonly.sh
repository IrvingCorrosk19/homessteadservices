#!/bin/sh
# READ-ONLY probe on shared n8n 2.3.6 for Concierge prep.
# - Confirms $vars availability for CONFIG (HOMESTEAD_INTERNAL_BASE)
# - Confirms Header Auth credential presence for CONCIERGE_INTERNAL_SECRET
# - Does NOT print secret values; does NOT create/edit/delete workflows
set -eu

echo "=== n8n shared vars/credentials probe (readonly) ==="
echo "at=$(TZ=America/Panama date -Iseconds)"

echo ""
echo "--- version ---"
docker exec n8n_n8n n8n --version 2>/dev/null || true
docker exec n8n_n8n sh -c 'printenv | awk -F= "/BLOCK_ENV|N8N_VERSION|GENERIC_TIMEZONE/{print \$1\"=SET\"}" | sort' || true

echo ""
echo "--- variables (names + lengths only) ---"
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT 'VAR|' || key || '|len=' || COALESCE(length(value::text),0)
FROM variables
ORDER BY key;
"

echo ""
echo "--- required CONFIG var ---"
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT 'NEED_VAR|HOMESTEAD_INTERNAL_BASE|' ||
  CASE WHEN EXISTS (SELECT 1 FROM variables WHERE key='HOMESTEAD_INTERNAL_BASE' AND length(value::text)>0)
       THEN 'PRESENT' ELSE 'MISSING' END;
SELECT 'NEED_VAR|CONCIERGE_INTERNAL_SECRET_IN_VARS|' ||
  CASE WHEN EXISTS (SELECT 1 FROM variables WHERE key='CONCIERGE_INTERNAL_SECRET' AND length(value::text)>0)
       THEN 'PRESENT_UNEXPECTED' ELSE 'ABSENT_OK_USE_CREDENTIAL' END;
"

echo ""
echo "--- credentials_entity (names/types only; no data) ---"
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT 'CRED_COUNT=' || COUNT(*) FROM credentials_entity;
SELECT 'CRED|' || id || '|' || name || '|' || type
FROM credentials_entity
ORDER BY name;
SELECT 'NEED_CRED|Homestead Concierge Internal|httpHeaderAuth|' ||
  CASE WHEN EXISTS (
    SELECT 1 FROM credentials_entity
    WHERE name='Homestead Concierge Internal' AND type='httpHeaderAuth'
  ) THEN 'PRESENT' ELSE 'MISSING' END;
"

echo ""
echo "--- Homestead workflows \$vars vs \$env (names only) ---"
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT 'WF|' || id || '|' || name || '|active=' || active || '|vars_refs=' ||
  (CASE WHEN nodes::text LIKE '%\$vars.%' THEN 'yes' ELSE 'no' END) || '|env_refs=' ||
  (CASE WHEN nodes::text LIKE '%\$env.%' THEN 'yes' ELSE 'no' END) || '|headerAuth=' ||
  (CASE WHEN nodes::text LIKE '%httpHeaderAuth%' OR nodes::text LIKE '%headerAuth%' THEN 'yes' ELSE 'no' END)
FROM workflow_entity
WHERE name ILIKE 'HOMESTEAD%'
ORDER BY name;
"

echo ""
echo "--- proof \$vars resolve via live Homestead executions (no payloads) ---"
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT 'EXEC|' || w.name || '|status=' || e.status || '|at=' || COALESCE(e.\"startedAt\"::text,'')
FROM execution_entity e
JOIN workflow_entity w ON w.id = e.\"workflowId\"
WHERE w.name ILIKE 'HOMESTEAD%'
  AND e.status IN ('success','error')
ORDER BY e.\"startedAt\" DESC NULLS LAST
LIMIT 8;
"

echo ""
echo "--- concierge webhook collision ---"
# n8n 2.x uses quoted camelCase column names in Postgres
docker exec n8n_postgres psql -U n8nuser -d n8n -At -c "
SELECT 'HOOK|' || COALESCE(wh.\"webhookPath\",'(none)') || '|wf=' || COALESCE(w.name,'?')
FROM webhook_entity wh
LEFT JOIN workflow_entity w ON w.id = wh.\"workflowId\"
WHERE COALESCE(wh.\"webhookPath\",'') ILIKE '%concierge%'
   OR COALESCE(w.name,'') ILIKE '%concierge%';
"

echo ""
echo "PROBE_DONE"
echo "Secrets never printed. Credential for Concierge secret must be httpHeaderAuth (not \$vars)."
