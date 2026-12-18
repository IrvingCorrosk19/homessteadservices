const Database = require("better-sqlite3");
const db = new Database("/app/data/homestead.sqlite");
const now = new Date().toISOString();

const reqs = db
  .prepare(
    `SELECT public_id FROM service_requests
     WHERE public_id LIKE 'HS-2026-%'
       AND (
         name LIKE 'A06 Push%'
         OR name LIKE 'Postverify%'
         OR message LIKE '%A06-SINGLE%'
         OR message LIKE '%A06-ONLY%'
         OR message LIKE '%POSTVERIFY OPS%'
         OR message LIKE '%CONTROLLED A06%'
       )`,
  )
  .all()
  .map((r) => r.public_id);

const appts = db
  .prepare(
    `SELECT appointment_id FROM revenue_appointments
     WHERE appointment_id LIKE 'HA-A06-E2E-%' OR notes LIKE 'a06%'`,
  )
  .all()
  .map((r) => r.appointment_id);

let cancelledReq = 0;
let cancelledAppt = 0;
let cancelledRem = 0;
for (const id of reqs) {
  cancelledReq += db.prepare(`UPDATE service_requests SET status='CANCELLED', updated_at=? WHERE public_id=? AND status!='CANCELLED'`).run(now, id).changes;
  db.prepare(`DELETE FROM automation_outbox WHERE correlation_id=? AND status IN ('PENDING','PROCESSING')`).run(id);
}
for (const id of appts) {
  cancelledAppt += db
    .prepare(`UPDATE revenue_appointments SET status='CANCELLED' WHERE appointment_id=? AND status!='CANCELLED'`)
    .run(id).changes;
  cancelledRem += db
    .prepare(
      `UPDATE control_push_reminders SET status='CANCELLED', updated_at=?, last_error='cleanup'
       WHERE appointment_id=? AND status IN ('PENDING','CLAIMED')`,
    )
    .run(now, id).changes;
}

console.log(
  JSON.stringify({
    ok: true,
    cancelledRequests: cancelledReq,
    cancelledAppointments: cancelledAppt,
    cancelledReminders: cancelledRem,
    requestIds: reqs,
    appointmentIds: appts,
  }),
);
db.close();
