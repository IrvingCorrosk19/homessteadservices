import { applyControlIsolatedEnv } from "./control-isolated-env.mjs";

applyControlIsolatedEnv(process.cwd());
const { getHomesteadDb } = await import("../src/lib/service-requests.ts");
const db = getHomesteadDb();
db.prepare("UPDATE content_settings SET paused = 0, updated_at = ? WHERE id = 1").run(new Date().toISOString());
console.log(db.prepare("SELECT paused, dry_run FROM content_settings WHERE id = 1").get());
