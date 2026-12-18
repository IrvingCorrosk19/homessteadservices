#!/bin/sh
# READ-ONLY reconcile helper during a real n8n outage.
# Does NOT flip AI_CONCIERGE_ENGINE, does NOT restore SQLite, does NOT replay turns.
# Usage: sh deploy/vps/reconcile-concierge-n8n-outage.sh
set -eu

echo "=== Concierge n8n outage reconcile (readonly) ==="
echo "at=$(TZ=America/Panama date -Iseconds)"
echo "policy=keep_data show_recoverable_error no_silent_engine_switch"

echo ""
echo "--- n8n container ---"
docker inspect n8n_n8n --format 'status={{.State.Status}} health={{if .State.Health}}{{.State.Health.Status}}{{else}}n/a{{end}}' 2>/dev/null || echo "n8n_n8n=MISSING"

echo ""
echo "--- stuck / recent n8n turns (last 2h) ---"
docker exec homestead_web node -e '
const Database=require("better-sqlite3");
const db=new Database("/app/data/homestead.sqlite",{readonly:true});
const rows=db.prepare(`
  SELECT status, COUNT(*) AS n
  FROM concierge_turns
  WHERE engine = "n8n"
    AND created_at > datetime("now","-2 hours")
  GROUP BY 1
  ORDER BY 1
`).all();
console.log(JSON.stringify({byStatus:rows},null,2));
const open=db.prepare(`
  SELECT id, conversation_id, status, created_at
  FROM concierge_turns
  WHERE engine = "n8n"
    AND status IN ("INTERPRETING","TOOLS","ACCEPTED","FAILED","TIMED_OUT")
    AND created_at > datetime("now","-2 hours")
  ORDER BY created_at DESC
  LIMIT 20
`).all();
console.log(JSON.stringify({recentOpen:open},null,2));
db.close();
'

echo ""
echo "NEXT:"
echo "1) Restore n8n health + Concierge webhook + Header Auth credential."
echo "2) Do NOT set AI_CONCIERGE_ENGINE mid-incident for pinned n8n chats."
echo "3) Ask users to resend last message after health is green (idempotency window)."
echo "4) Rollback 'new conversations to legacy' is a separate deliberate action:"
echo "   CONFIRM=YES sh deploy/vps/rollback-concierge-n8n-engine.sh"
echo "RECONCILE_READONLY_DONE"
