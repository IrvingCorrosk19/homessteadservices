import { applyControlIsolatedEnv } from "./control-isolated-env.mjs";
applyControlIsolatedEnv(process.cwd());
const { getHomesteadDb } = await import("../src/lib/service-requests.ts");
const db = getHomesteadDb();
db.prepare("UPDATE content_settings SET paused = 0, updated_at = ? WHERE id = 1").run(new Date().toISOString());
console.log("settings", db.prepare("SELECT paused, dry_run FROM content_settings WHERE id = 1").get());

const BASE = "http://127.0.0.1:3000";
async function waitReady() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(BASE + "/api/admin/login", {
        method: "POST",
        headers: { "content-type": "application/json", "X-Homestead-Client": "control-mobile" },
        body: JSON.stringify({ password: "control-local" }),
      });
      if (r.status !== 500 && r.status !== 502) {
        const j = await r.json();
        if (j.session) return j;
        if (r.status === 429) {
          await new Promise((r) => setTimeout(r, 2000));
          continue;
        }
        console.log("login_body", j);
      }
    } catch {
      /* starting */
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("server_not_ready");
}

const auth = await waitReady();
const headers = {
  Authorization: `Bearer ${auth.session}`,
  "X-Homestead-Client": "control-mobile",
  "X-CSRF-Token": auth.csrf,
  "content-type": "application/json",
};
const job = await fetch(`${BASE}/api/admin/content/jobs/HC-2026-000005`, {
  headers: { Authorization: headers.Authorization, "X-Homestead-Client": "control-mobile" },
}).then((r) => r.json());
const j = job.job || job;
console.log("before", { status: j.status, paused: j.paused, actions: j.actions, ready: j.publishImageReady });

const appr = await fetch(`${BASE}/api/admin/content/jobs/HC-2026-000005/action`, {
  method: "POST",
  headers,
  body: JSON.stringify({
    action: "approve_and_schedule",
    version: j.version || 1,
    idempotencyKey: "phys-appr-005c",
  }),
}).then((r) => r.json());
console.log("approve", { ok: appr.ok, error: appr.error, scheduled: appr.scheduled, status: appr.job?.status });

const pub = await fetch(`${BASE}/api/admin/content/jobs/HC-2026-000005/action`, {
  method: "POST",
  headers,
  body: JSON.stringify({
    action: "publish_now",
    version: appr.job?.version || j.version || 1,
    confirm: true,
    idempotencyKey: "phys-pub-005c",
  }),
}).then((r) => r.json());
console.log("publish", {
  ok: pub.ok,
  error: pub.error,
  pubs: (pub.job?.publications || []).map((p) => ({
    platform: p.platform,
    status: p.status,
    permalink: p.permalink,
  })),
});
