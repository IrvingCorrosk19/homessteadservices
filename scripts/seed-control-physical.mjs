/**
 * Seed ficticio SOLO para data/control-dev (aislamiento).
 * Crea solicitudes con/sin cita, contenido y un job álbum listo.
 */
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { rmSync } from "node:fs";
import { applyControlIsolatedEnv, assertSafeToMutateControlDev } from "./control-isolated-env.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = applyControlIsolatedEnv(root, "dev");
assertSafeToMutateControlDev(dataDir, "seed-physical");

// Fresh isolated DB for physical A06 session
rmSync(join(dataDir, "homestead.sqlite"), { force: true });
rmSync(join(dataDir, "homestead.sqlite-wal"), { force: true });
rmSync(join(dataDir, "homestead.sqlite-shm"), { force: true });

const sharp = (await import("sharp")).default;
const { getHomesteadDb, saveServiceRequest, updateRequestStatus } = await import("../src/lib/service-requests.ts");
getHomesteadDb();

const { ingestCanonicalLead, createAppointment } = await import("../src/lib/revenue-store.ts");
const { ingestControlPhotos } = await import("../src/lib/control-intake.ts");
const { tryApproveContentJob, updateJob } = await import("../src/lib/content-catalog.ts");
const { assertIsolatedSecretsCleared, isControlIsolated, listSimulatedCalls } =
  await import("../src/lib/control-isolation.ts");

assertIsolatedSecretsCleared();
if (!isControlIsolated()) throw new Error("not_isolated");

function jpeg(label, color) {
  return sharp({
    create: { width: 1080, height: 1350, channels: 3, background: color },
  })
    .jpeg()
    .toBuffer();
}

const hsReject = saveServiceRequest({
  name: "Ana Prueba",
  phone: "+50760001111",
  email: "ana.prueba@example.invalid",
  property: "house",
  service: "plumbing",
  message: "Fuga ficticia para rechazo sin cita",
  photos: [],
  isTest: true,
});

const hsWithAppt = saveServiceRequest({
  name: "Bruno Prueba",
  phone: "+50760002222",
  email: "bruno.prueba@example.invalid",
  property: "apartment",
  service: "electrical",
  message: "Corto ficticio con cita abierta",
  photos: [],
  isTest: true,
});

const rev = { ingestCanonicalLead, createAppointment };
rev.ingestCanonicalLead({
  leadId: hsWithAppt.publicId,
  name: "Bruno Prueba",
  phone: "+50760002222",
  email: "bruno.prueba@example.invalid",
  service: "electrical",
  problem: "Corto ficticio",
  photoCount: 0,
  source: "WEBSITE_FORM",
  isTest: true,
  skipFollowUp: true,
});

const apptId = createAppointment(hsWithAppt.publicId, "2099-06-15", "10:00", "PROPOSED", {
  notes: "cita ficticia aislada",
  source: "ADMIN",
});

const hsCancel = saveServiceRequest({
  name: "Carla Prueba",
  phone: "+50760003333",
  email: "carla.prueba@example.invalid",
  property: "house",
  service: "ac",
  message: "Servicio aceptado ficticio para cancelar",
  photos: [],
  isTest: true,
});
updateRequestStatus(hsCancel.publicId, "IN_PROGRESS");
rev.ingestCanonicalLead({
  leadId: hsCancel.publicId,
  name: "Carla Prueba",
  phone: "+50760003333",
  email: "carla.prueba@example.invalid",
  service: "ac",
  problem: "AC ficticio",
  photoCount: 0,
  source: "WEBSITE_FORM",
  isTest: true,
  skipFollowUp: true,
});
const apptCancel = createAppointment(hsCancel.publicId, "2099-06-16", "14:00", "CONFIRMED", {
  notes: "cita a liberar",
  source: "ADMIN",
});

const albumBytes = await Promise.all([
  jpeg("1", { r: 40, g: 70, b: 110 }),
  jpeg("2", { r: 110, g: 70, b: 40 }),
  jpeg("3", { r: 40, g: 110, b: 70 }),
]);
const album = await ingestControlPhotos({
  files: albumBytes.map((bytes, i) => ({ filename: `album-${i + 1}.jpg`, bytes })),
  note: "álbum ficticio A06",
  actor: "physical-seed",
  publishMode: "album",
});
if (album.ok && album.publicId) {
  tryApproveContentJob(album.publicId, "seed");
  updateJob(album.publicId, { approvedVersion: 1, status: "APPROVED" });
}

const separate = await ingestControlPhotos({
  files: [
    { filename: "sep-1.jpg", bytes: await jpeg("S", { r: 80, g: 80, b: 80 }) },
    { filename: "sep-2.jpg", bytes: await jpeg("T", { r: 120, g: 90, b: 60 }) },
  ],
  note: "separado ficticio",
  actor: "physical-seed",
  publishMode: "separate",
});

console.log(
  JSON.stringify(
    {
      isolated: true,
      dataDir,
      passwordHint: "control-local (solo aislado)",
      metaSimulated: true,
      outboundSecretsCleared: true,
      requests: {
        rejectNoAppt: hsReject.publicId,
        rejectOrSecurityWithAppt: hsWithAppt.publicId,
        appointmentId: apptId,
        cancelAccepted: hsCancel.publicId,
        appointmentToFree: apptCancel,
      },
      content: {
        album: album.publicId,
        separate: separate.items?.filter((i) => i.ok).map((i) => i.publicId),
      },
      simulatedCalls: listSimulatedCalls().length,
    },
    null,
    2,
  ),
);
