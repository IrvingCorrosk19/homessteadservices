const path = require('path');
async function main() {
  // Use better-sqlite3 soft cancel status if module path hard
  const Database = require('better-sqlite3');
  const db = new Database('/app/data/homestead.sqlite');
  const now = new Date().toISOString();
  db.prepare(`UPDATE service_requests SET status='CANCELLED', cancelled_at=?, cancellation_reason=?, cancellation_source=?, is_test=1 WHERE public_id=?`)
    .run(now, 'controlled_deploy_fixture_cleanup', 'OPS_CLEANUP', 'HS-2026-000129');
  try {
    db.prepare(`UPDATE revenue_appointments SET status='CANCELLED', updated_at=? WHERE request_public_id=? OR request_id=?`)
      .run(now, 'HS-2026-000129', 'HS-2026-000129');
  } catch (e) {
    try {
      db.prepare(`UPDATE revenue_appointments SET status='CANCELLED', updated_at=? WHERE public_id=?`).run(now, 'HA-618faf55');
    } catch (e2) { console.log('appt_update', e2.message); }
  }
  console.log('CLEANED HS-2026-000129');
}
main();
