#!/usr/bin/env bash
set -euo pipefail
echo "=== env (names only / masked) ==="
docker exec homestead_web printenv | grep -E '^(CONTROL_PUSH_|N8N_CONTROL_PUSH_|N8N_HOMESTEAD_|AUTOMATION_DISPATCH_|APPOINTMENT_REMINDER_|TELEGRAM_|OPS_TELEGRAM_)' \
  | sed -E 's/(TOKEN|SECRET|URL|ALIASES)=.*/\1=***/' | sort
echo "=== db ==="
docker exec -w /app homestead_web node -e '
const Database = require("better-sqlite3");
const db = new Database("/app/data/homestead.sqlite", { readonly: true });
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type=\"table\"").all()
  .map(r => r.name).filter(n => /push|fcm|device|operator|outbox|telegram/i.test(n));
console.log("tables=" + tables.join(","));
try {
  const devices = db.prepare(
    "SELECT subject_id, platform, env, length(token) as token_len, revoked_at IS NOT NULL as revoked, updated_at, last_seen_at FROM control_push_devices ORDER BY updated_at DESC LIMIT 10"
  ).all();
  console.log("devices=" + JSON.stringify(devices));
} catch (e) { console.log("devices_err=" + e.message); }
try {
  console.log("push_outbox=" + JSON.stringify(
    db.prepare("SELECT event_type, status, count(*) c FROM control_push_outbox GROUP BY event_type, status").all()
  ));
} catch (e) { console.log("push_outbox_err=" + e.message); }
try {
  console.log("reminders=" + JSON.stringify(
    db.prepare("SELECT status, count(*) c FROM control_push_reminders GROUP BY status").all()
  ));
} catch (e) { console.log("reminders_err=" + e.message); }
try {
  console.log("operators=" + JSON.stringify(
    db.prepare("SELECT id, role, display_name, telegram_chat_id, active, notify_requests, notify_appointments, notify_content FROM telegram_operators ORDER BY id").all()
  ));
} catch (e) { console.log("ops_err=" + e.message); }
try {
  console.log("automation_outbox=" + JSON.stringify(
    db.prepare("SELECT event_type, status, count(*) c FROM automation_outbox GROUP BY event_type, status ORDER BY 1,2").all()
  ));
} catch (e) { console.log("ao_err=" + e.message); }
'
echo "=== image ==="
docker inspect homestead_web --format '{{.Config.Image}} {{.Image}}'
docker exec homestead_web sh -c 'cat /app/.git-sha 2>/dev/null || cat /app/GIT_SHA 2>/dev/null || echo no_sha_file; ls /app/package.json >/dev/null && node -e "console.log(require(\"/app/package.json\").version||\"\")"'
