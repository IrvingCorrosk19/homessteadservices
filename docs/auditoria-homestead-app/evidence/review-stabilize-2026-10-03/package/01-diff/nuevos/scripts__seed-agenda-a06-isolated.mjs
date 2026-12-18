import { applyControlIsolatedEnv } from "./control-isolated-env.mjs";

const root = process.cwd();
applyControlIsolatedEnv(root);
const { saveServiceRequest, updateRequestStatus, getHomesteadDb } = await import("../src/lib/service-requests.ts");
const { ingestCanonicalLead, createAppointment } = await import("../src/lib/revenue-store.ts");

const panama = new Date(Date.now() - 5 * 3600_000);
const y = panama.getUTCFullYear();
const m = String(panama.getUTCMonth() + 1).padStart(2, "0");
const d = String(panama.getUTCDate()).padStart(2, "0");
const today = `${y}-${m}-${d}`;
const tomorrowDate = new Date(Date.UTC(y, panama.getUTCMonth(), panama.getUTCDate() + 1));
const tomorrow = `${tomorrowDate.getUTCFullYear()}-${String(tomorrowDate.getUTCMonth() + 1).padStart(2, "0")}-${String(tomorrowDate.getUTCDate()).padStart(2, "0")}`;

function makeLead(name, phone, service, message, zone) {
  const hs = saveServiceRequest({
    name,
    phone,
    email: `${phone.replace(/\D/g, "")}@example.invalid`,
    property: "house",
    service,
    message,
    photos: [],
    isTest: true,
  });
  updateRequestStatus(hs.publicId, "IN_PROGRESS");
  ingestCanonicalLead({
    leadId: hs.publicId,
    name,
    phone,
    email: `${phone.replace(/\D/g, "")}@example.invalid`,
    service,
    problem: message,
    location: zone,
    photoCount: 0,
    source: "ADMIN",
    isTest: true,
    skipFollowUp: true,
  });
  return hs.publicId;
}

function upsertAppt(leadId, date, time, status, assignedTo) {
  const id = createAppointment(leadId, date, time, status, { source: "ADMIN", notes: "fixture-agenda-a06" });
  if (!id) {
    console.log("create failed", leadId, date, time, status);
    return null;
  }
  if (assignedTo) {
    getHomesteadDb().prepare("UPDATE revenue_appointments SET assigned_to = ? WHERE appointment_id = ?").run(assignedTo, id);
  }
  console.log("created", id, leadId, date, time, status, assignedTo || "(sin asignar)");
  return id;
}

const a = makeLead("Agenda A06 Confirmada", "+50761110001", "locksmith", "Cerradura fixture A06", "San Francisco");
const b = makeLead("Agenda A06 Propuesta", "+50761110002", "ac", "AC fixture A06", "Costa del Este");
const c = makeLead("Agenda A06 Completada", "+50761110003", "plumbing", "Plomería fixture A06", "El Cangrejo");

upsertAppt(a, today, "10:00", "CONFIRMED", "Irvin");
upsertAppt(b, today, "14:00", "PROPOSED", "");
upsertAppt(c, tomorrow, "09:00", "COMPLETED", "Equipo Homestead");
console.log("today", today, "tomorrow", tomorrow);
