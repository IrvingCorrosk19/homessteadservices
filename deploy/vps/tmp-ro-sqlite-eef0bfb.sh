#!/bin/sh
set -eu
OUT=/tmp/cand-eef0bfb-ro-prod
mkdir -p "$OUT"

docker exec homestead_web node -e '
const Database=require("better-sqlite3");
const db=new Database("/app/data/homestead.sqlite",{readonly:true});
const cols=db.prepare("PRAGMA table_info(concierge_conversations)").all().map(c=>c.name);
console.log("conv_cols="+cols.join(","));
console.log("agent_version_col="+(cols.includes("agent_version")?1:0));
console.log("integrity="+db.prepare("PRAGMA integrity_check").get().integrity_check);
console.log("conv_count="+db.prepare("SELECT COUNT(*) AS c FROM concierge_conversations").get().c);
const eng=db.prepare("SELECT COALESCE(NULLIF(engine,\"\"),\"(empty)\") AS e, COUNT(*) AS c FROM concierge_conversations GROUP BY 1").all();
console.log("engine_dist="+JSON.stringify(eng));
const srCols=db.prepare("PRAGMA table_info(service_requests)").all().map(c=>c.name);
console.log("sr_conversation_id_col="+(srCols.includes("conversation_id")?1:0));
console.log("sr_count="+db.prepare("SELECT COUNT(*) AS c FROM service_requests").get().c);
console.log("appt_count="+db.prepare("SELECT COUNT(*) AS c FROM revenue_appointments").get().c);
' | tee "$OUT/sqlite-ro.txt"

docker exec n8n_postgres psql -U n8n -d n8n -t -A -c \
  "SELECT id||'|'||name||'|active='||(active::text) FROM workflow_entity WHERE lower(name) LIKE '%homestead%' AND lower(name) LIKE '%concierge%' ORDER BY name;" \
  2>&1 | tee "$OUT/n8n-workflows.txt" || true

# webhook path presence (no secrets)
docker exec n8n_postgres psql -U n8n -d n8n -t -A -c \
  "SELECT webhookpath||'|method='||method||'|workflowid='||\"workflowId\" FROM webhook_entity WHERE webhookpath LIKE '%homestead-concierge%' ORDER BY webhookpath;" \
  2>&1 | tee "$OUT/n8n-webhooks.txt" || true

echo OUT=$OUT
