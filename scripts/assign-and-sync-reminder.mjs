/** Assign op:2 and sync push reminder for an appointment (verification helper). */
process.env.DATA_DIR = process.env.DATA_DIR || "data/agent-dev";
process.env.CONTROL_PUSH_SUBJECT_ID = process.env.CONTROL_PUSH_SUBJECT_ID || "op:2";

const appointmentId = process.argv[2];
if (!appointmentId) {
  console.error("usage: assign-and-sync-reminder.mjs <appointmentId>");
  process.exit(2);
}

const { setAppointmentAssignee, syncAppointmentPushReminder, processDuePushReminders, drainControlPushOutbox } =
  await import("../src/lib/control-push.ts");

const assigned = setAppointmentAssignee(appointmentId, "op:2");
const synced = syncAppointmentPushReminder(appointmentId);
const due = await processDuePushReminders(8);
const drained = await drainControlPushOutbox(8);
console.log(JSON.stringify({ assigned, synced, due, drained }, null, 2));
