/**
 * is_test=1 requests must not enter SLA, rescue, hot-lead, appointment reminders or recovery.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const dataDir = mkdtempSync(join(tmpdir(), "hs-exclude-"));
process.env.DATA_DIR = dataDir;
process.env.CONTENT_DRY_RUN = "true";
process.env.AUTOMATION_DISPATCH_ENABLED = "false";
process.chdir(root);

let failed = 0;
function ok(name: string, value: boolean) {
  if (!value) {
    failed += 1;
    console.error("FAIL", name);
  } else console.log("PASS", name);
}

async function main() {
  const { saveServiceRequest, getHomesteadDb } = await import("../src/lib/service-requests");
  const { ingestSavedRequest } = await import("../src/lib/revenue-ingest");
  const { listSlaDue, listRescueDue } = await import("../src/lib/ops-store");
  const { listUnattendedHotLeads, listReminderAppointments, createAppointment, getLead } = await import(
    "../src/lib/revenue-store"
  );
  const { createServiceJob, completeServiceJob, getServiceJob } = await import("../src/lib/job-store");
  const { recordSatisfaction } = await import("../src/lib/post-service");
  const { enqueueSlaAlerts, enqueueRescueAlerts } = await import("../src/lib/ops-engine");
  const { businessYmd } = await import("../src/lib/appointment-time");

  const testReq = saveServiceRequest({
    name: "Cliente de prueba",
    phone: "60001111",
    email: "exclude-test@example.com",
    property: "apartment",
    service: "locksmith",
    message: "CAMPAIGN-ENGINE-TEST exclusión de recordatorios y recovery.",
    photos: [],
    isTest: true,
  });
  ingestSavedRequest(testReq);

  const liveReq = saveServiceRequest({
    name: "Cliente real",
    phone: "66772233",
    email: "exclude-live@example.com",
    property: "house",
    service: "locksmith",
    message: "Necesito evaluar la instalación de una cerradura digital en la puerta principal.",
    photos: [],
    isTest: false,
  });
  ingestSavedRequest(liveReq);

  const db = getHomesteadDb();
  const old = new Date(Date.now() - 20 * 60_000).toISOString();
  for (const id of [testReq.publicId, liveReq.publicId]) {
    db.prepare("UPDATE service_requests SET created_at = ?, updated_at = ? WHERE public_id = ?").run(old, old, id);
    db.prepare(
      "UPDATE revenue_leads SET created_at = ?, updated_at = ?, temperature = 'HOT', pipeline_stage = 'NEW', next_action = 'CALL' WHERE lead_id = ?",
    ).run(old, old, id);
  }

  const sla = listSlaDue("first");
  ok("SLA excludes is_test request", !sla.some((row) => row.public_id === testReq.publicId));
  ok("SLA still includes live request", sla.some((row) => row.public_id === liveReq.publicId));

  enqueueSlaAlerts();
  const slaOutbox = db
    .prepare("SELECT correlation_id FROM automation_outbox WHERE event_type IN ('sla.first_response','sla.escalation')")
    .all() as Array<{ correlation_id: string }>;
  ok("SLA outbox excludes test", !slaOutbox.some((row) => row.correlation_id === testReq.publicId));

  const rescue = listRescueDue(15 * 60_000);
  ok("rescue excludes is_test lead", !rescue.some((lead) => lead?.leadId === testReq.publicId));
  enqueueRescueAlerts();
  const rescueOutbox = db
    .prepare("SELECT correlation_id FROM automation_outbox WHERE event_type = 'lead.rescue_eligible'")
    .all() as Array<{ correlation_id: string }>;
  ok("rescue outbox excludes test", !rescueOutbox.some((row) => row.correlation_id === testReq.publicId));

  const hot = listUnattendedHotLeads(15 * 60_000);
  ok("hot-lead list excludes is_test", !hot.some((lead) => lead?.leadId === testReq.publicId));

  const tomorrow = businessYmd(new Date(), 1);
  createAppointment(testReq.publicId, tomorrow, "18:00", "CONFIRMED");
  createAppointment(liveReq.publicId, tomorrow, "19:00", "CONFIRMED");
  const reminders = listReminderAppointments();
  ok("appointment reminders exclude is_test", !reminders.some((item) => item.leadId === testReq.publicId));
  ok("appointment reminders keep live", reminders.some((item) => item.leadId === liveReq.publicId));

  const testLead = getLead(testReq.publicId);
  ok("test lead flagged", Boolean(testLead?.isTest));
  const created = createServiceJob({ leadId: testReq.publicId });
  ok("test job created", created.ok && Boolean(created.jobId));
  completeServiceJob(created.jobId, "test", { skipFollowup: false });
  const job = getServiceJob(created.jobId);
  ok("test job skipped post-service followup", !job?.followupStatus || job.followupStatus === "");
  const followOutbox = db
    .prepare("SELECT COUNT(*) n FROM automation_outbox WHERE event_type = 'post_service.followup_due' AND correlation_id = ?")
    .get(created.jobId) as { n: number };
  ok("test job has no followup outbox", followOutbox.n === 0);

  const token = randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + 86400000).toISOString();
  db.prepare(
    `INSERT INTO job_feedback_tokens (token, job_id, cycle, expires_at, used_at, response, created_at)
     VALUES (?, ?, 1, ?, NULL, '', datetime('now'))`,
  ).run(token, created.jobId, expires);
  recordSatisfaction(token, "NEEDS_HELP");
  const recovery = getServiceJob(created.jobId);
  ok("test job does not open recovery", !recovery?.recoveryStatus || recovery.recoveryStatus === "");
  const recoveryOutbox = db
    .prepare(
      "SELECT COUNT(*) n FROM automation_outbox WHERE event_type = 'customer.service_recovery_requested' AND correlation_id = ?",
    )
    .get(created.jobId) as { n: number };
  ok("test job has no recovery alert", recoveryOutbox.n === 0);
}

main()
  .then(() => {
    if (failed) {
      console.error(`\nTEST EXCLUSION FAILED: ${failed}`);
      process.exit(1);
    }
    console.log("\nTEST EXCLUSION PASS");
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
