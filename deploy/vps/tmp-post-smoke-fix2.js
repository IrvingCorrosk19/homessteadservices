const Database = require("better-sqlite3");
const db = new Database("/app/data/homestead.sqlite");

const apptCols = db.prepare("PRAGMA table_info(revenue_appointments)").all().map((c) => c.name);
const srCols = db.prepare("PRAGMA table_info(service_requests)").all().map((c) => c.name);
console.log("appt_cols=" + apptCols.join(","));
console.log("sr_has_cid=" + (srCols.includes("conversation_id") ? 1 : 0));

const leads = ["HS-2026-000142", "HS-2026-000143"];
for (const lead of leads) {
  const sr = db
    .prepare(`SELECT public_id, is_test, status, name FROM service_requests WHERE public_id = ?`)
    .get(lead);
  const appts = db
    .prepare(`SELECT appointment_id, status, date, start_time FROM revenue_appointments WHERE lead_id = ?`)
    .all(lead);
  const open = appts.filter((a) => !["CANCELLED", "NO_SHOW"].includes(String(a.status || "")));
  if (open.length) {
    db.prepare(
      `UPDATE revenue_appointments SET status='CANCELLED' WHERE lead_id=? AND status NOT IN ('CANCELLED','NO_SHOW')`,
    ).run(lead);
  }
  if (sr && sr.status !== "CANCELLED") {
    db.prepare(`UPDATE service_requests SET status='CANCELLED' WHERE public_id=?`).run(lead);
  }
  if (sr && Number(sr.is_test) !== 1) {
    db.prepare(`UPDATE service_requests SET is_test=1 WHERE public_id=?`).run(lead);
  }
  let outbox = [];
  try {
    outbox = db
      .prepare(
        `SELECT event_type, status, correlation_id FROM automation_outbox WHERE correlation_id = ? ORDER BY rowid DESC LIMIT 5`,
      )
      .all(lead);
  } catch (e) {
    outbox = [{ error: String(e.message || e) }];
  }
  console.log(
    JSON.stringify({
      lead,
      sr_before: sr,
      appts,
      open_after: db
        .prepare(
          `SELECT appointment_id,status FROM revenue_appointments WHERE lead_id=? AND status NOT IN ('CANCELLED','NO_SHOW')`,
        )
        .all(lead),
      sr_after: db
        .prepare(`SELECT public_id,is_test,status FROM service_requests WHERE public_id=?`)
        .get(lead),
      outbox,
    }),
  );
}

const pins = db
  .prepare(
    `SELECT COALESCE(NULLIF(engine,''),'(empty)') e, COALESCE(NULLIF(agent_version,''),'(empty)') a, COUNT(*) c
     FROM concierge_conversations GROUP BY 1,2`,
  )
  .all();
console.log("pin_dist=" + JSON.stringify(pins));

const v2 = db
  .prepare(`SELECT COUNT(*) c FROM concierge_conversations WHERE engine='n8n' AND COALESCE(agent_version,'')=''`)
  .get();
const v4 = db
  .prepare(`SELECT COUNT(*) c FROM concierge_conversations WHERE agent_version='v4'`)
  .get();
console.log("n8n_unversioned=" + v2.c + " v4_pinned=" + v4.c);
db.close();
