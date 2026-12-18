/**
 * A01 regression: "Hola" must greet / ask open need — never phone-first.
 * Isolated: http://127.0.0.1:3095 with n8n remote.
 */
const BASE = process.env.CONCIERGE_BASE || "http://127.0.0.1:3095";

async function main() {
  const res = await fetch(`${BASE}/api/concierge/chat`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: BASE,
    },
    body: JSON.stringify({ message: "Hola" }),
  });
  const data = await res.json();
  const reply = String(data.reply || "");
  const phoneFirst =
    /tel[eé]fono|completar el registro|compartes un tel/i.test(reply) &&
    !/servicio|puedo ayudar|est[aá] pasando/i.test(reply);
  const openAsk = /servicio|puedo ayudar|est[aá] pasando|cu[eé]ntame/i.test(reply);
  const pass = res.ok && data.ok !== false && openAsk && !phoneFirst;
  console.log(
    JSON.stringify(
      {
        pass,
        status: res.status,
        engine: data.engine,
        nextAction: data.nextAction,
        n8nExecutionId: data.n8nExecutionId,
        modelHint: data.correlation || null,
        reply: reply.slice(0, 220),
        phoneFirst,
        openAsk,
      },
      null,
      2,
    ),
  );
  process.exit(pass ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
