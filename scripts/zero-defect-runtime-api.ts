/**
 * Real API route integration: POST /api/concierge/chat → conciergeTurn.
 * Not a second semantic engine. Isolated DATA_DIR. No production notify.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dataDir = mkdtempSync(join(tmpdir(), "hs-runtime-api-"));
process.env.DATA_DIR = dataDir;
process.env.OPENAI_API_KEY = "";
process.env.AI_CONCIERGE_DRY_RUN = "true";
process.env.AUTOMATION_DISPATCH_ENABLED = "false";
process.env.HOMESTEAD_TELEGRAM_CHAT_ID = "";
process.env.AI_CONCIERGE_ENABLED = "true";

let failed = 0;
function ok(name: string, value: boolean) {
  if (!value) {
    failed += 1;
    console.error("FAIL", name);
  } else console.log("PASS", name);
}

async function main() {
  const { POST } = await import("../src/app/api/concierge/chat/route");
  const { createConversation, getConversation } = await import("../src/lib/concierge-store");
  const { getHomesteadDb } = await import("../src/lib/service-requests");

  const counts = () =>
    Number((getHomesteadDb().prepare("SELECT COUNT(*) AS n FROM service_requests").get() as { n: number }).n);

  async function apiTurn(conversationId: string, message: string) {
    const req = new Request("http://localhost/api/concierge/chat", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: `hs_cid=${conversationId}`,
        origin: "http://localhost",
        host: "localhost",
      },
      body: JSON.stringify({ message, conversationId }),
    });
    const res = await POST(req);
    const body = (await res.json()) as { ok?: boolean; reply?: string; error?: string; leadId?: string | null };
    return { status: res.status, body, state: getConversation(conversationId)?.state };
  }

  function newConv() {
    return createConversation("127.0.0.1", { hs_test: "1" }, true);
  }

  const beforeA = counts();
  const aId = newConv();
  const a = await apiTurn(aId, "Hola quiero uns ervicios que me ofreces?");
  ok("RUNTIME A catalog via API HS+0", counts() === beforeA && !a.state?.activeLeadId);

  const cId = newConv();
  const beforeC = counts();
  await apiTurn(cId, "seme danio algo debajo del fregador");
  ok("RUNTIME C vague via API HS+0", counts() === beforeC && !getConversation(cId)?.state.activeLeadId);

  const dId = newConv();
  const beforeD = counts();
  await apiTurn(dId, "Tengo una fuga y necesito que vengan.");
  ok("RUNTIME D1 actionable HS+1", counts() === beforeD + 1);
  await apiTurn(dId, "Estoy en Edison Park.");
  const packed = await apiTurn(
    dId,
    "Sí, soy Irving Corro, mi número es 65242345. Si pueden venir mañana como a las 10 de la mañana sería perfecto porque la fuga está empeorando.",
  );
  const pst = packed.state;
  ok("RUNTIME D name", /irving/i.test(pst?.name || ""));
  ok("RUNTIME D phone", pst?.contactStatus === "VALID");
  ok("RUNTIME D date", Boolean(pst?.preferredDate));
  ok("RUNTIME D time", /^\d{2}:\d{2}$/.test(pst?.preferredTime || ""));
  ok("RUNTIME D no when reask", !/qu[eé]\s+d[ií]a(?:\s+y\s+hora)?/i.test(packed.body.reply || ""));
  ok("RUNTIME D no extra HS", counts() === beforeD + 1);

  const infoId = newConv();
  const beforeInfo = counts();
  for (const text of ["¿Qué servicios ofrecen?", "Estoy cotizando pintura", "¿hacen plomería?"]) {
    await apiTurn(infoId, text);
  }
  ok("RUNTIME informational API HS+0", counts() === beforeInfo);

  const services = ["plomero", "aire", "pintor", "cerrajero", "electricista"];
  const zones = ["Edison Park", "Betania", "Costa del Este", "San Francisco", "Pueblo Nuevo"];
  const times = ["10", "11", "2", "3", "4"];
  let gLost = 0;
  let gHsWrong = 0;
  for (let i = 0; i < 100; i += 1) {
    const id = newConv();
    const before = counts();
    const svc = services[i % services.length];
    const zone = zones[i % zones.length];
    const clock = times[i % times.length];
    const msg = `Necesito un ${svc}, estoy en ${zone}, llámame al 6555${String(1000 + (i % 8000)).padStart(4, "0")}, mañana a las ${clock}`;
    const turn = await apiTurn(id, msg);
    const st = turn.state;
    if (counts() !== before + 1) gHsWrong += 1;
    const hasZone = new RegExp(zone.split(" ")[0], "i").test(st?.location || st?.facts?.location || "");
    const hasWhen = Boolean(st?.preferredDate) && Boolean(st?.preferredTime);
    const hasPhone = st?.contactStatus === "VALID" || st?.contactStatus === "INCOMPLETE";
    if (!hasZone || !hasWhen || !hasPhone) gLost += 1;
  }
  ok("HOLDOUT G2 API 100 packed HS+1 each", gHsWrong === 0);
  ok("HOLDOUT G2 API critical facts retained", gLost === 0);

  let hCorrupt = 0;
  for (let c = 0; c < 2; c += 1) {
    const id = newConv();
    const before = counts();
    await apiTurn(id, "Necesito un plomero.");
    for (let t = 0; t < 74; t += 1) {
      const text =
        t % 11 === 0
          ? "¿cuántas solicitudes tengo?"
          : t % 7 === 0
            ? "gracias"
            : t % 5 === 0
              ? "ok sigamos"
              : "la fuga sigue, ya les dije la zona";
      await apiTurn(id, text);
    }
    if (counts() !== before + 1) hCorrupt += 1;
    const st = getConversation(id)?.state;
    if (!st?.activeLeadId) hCorrupt += 1;
  }
  ok("HOLDOUT H2 API 2x75 turns one HS", hCorrupt === 0);

  const jId = newConv();
  const beforeJ = counts();
  const [j1, j2] = await Promise.all([
    apiTurn(jId, "Necesito un cerrajero."),
    apiTurn(jId, "Necesito un cerrajero."),
  ]);
  const busy = [j1, j2].filter((row) => row.body.error === "busy" || row.status === 200 && row.body.ok === false).length;
  const created = counts() - beforeJ;
  ok("HOLDOUT J2 API inflight not two HS", created <= 1);
  ok("HOLDOUT J2 one busy or one writer", busy >= 1 || created === 1);

  process.env.CONCIERGE_TEST_INJECT = "AI_PROVIDER_FAILURE";
  const iId = newConv();
  const beforeI = counts();
  await apiTurn(iId, "Necesito un electricista.");
  const afterI1 = counts();
  await apiTurn(iId, "Necesito un electricista.");
  process.env.CONCIERGE_TEST_INJECT = "";
  ok("HOLDOUT I2 inject does not duplicate HS", afterI1 <= beforeI + 1 && counts() === afterI1);

  if (failed) {
    console.error(`ZERO_DEFECT_RUNTIME_API_FAILED ${failed}`);
    process.exit(1);
  }
  console.log("ZERO_DEFECT_RUNTIME_API_OK");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
