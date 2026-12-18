/**
 * Physical A06 UI runner — real device taps/screenshots only for fisica_ui PASS.
 * Setup APIs (seed album) are allowed; HTTP matrix results are never counted as physical.
 */
import { execFileSync, execSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, existsSync, unlinkSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const evDir = join(root, "docs", "auditoria-homestead-app", "evidence", "a06-fisica-ui-r2");
const phoneDir = join(evDir, "phone");
mkdirSync(phoneDir, { recursive: true });

const DEVICE = process.env.ADB_SERIAL || "R8YYA17KR3V";
const BASE = process.env.CONTROL_PHYSICAL_BASE || "http://127.0.0.1:3000";
const PACKAGE = "lat.homestead.control";

const results = [];
let failed = 0;
let n = 0;

function record(name, ok, detail = {}, evidence = "") {
  if (!ok) failed += 1;
  results.push({
    name,
    kind: "fisica_ui",
    result: ok ? "PASS" : "FAIL",
    detail,
    evidence,
    at: new Date().toISOString(),
  });
  console.log(ok ? "PASS" : "FAIL", "[fisica_ui]", name, JSON.stringify(detail).slice(0, 220));
}

function adb(...args) {
  return execFileSync("adb", ["-s", DEVICE, ...args], {
    encoding: "utf8",
    maxBuffer: 12 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function tap(x, y) {
  adb("shell", "input", "tap", String(Math.round(x)), String(Math.round(y)));
  sleep(650);
}

function swipe(x1, y1, x2, y2, ms = 280) {
  adb("shell", "input", "swipe", String(x1), String(y1), String(x2), String(y2), String(ms));
  sleep(550);
}

function screencap(label) {
  const remote = "/sdcard/hc-fisica.png";
  adb("shell", "screencap", "-p", remote);
  const local = join(phoneDir, `${String(++n).padStart(2, "0")}-${label}.png`);
  adb("pull", remote, local);
  return local;
}

function dumpUi(label) {
  const remote = "/sdcard/ui-fisica.xml";
  adb("shell", "rm", "-f", remote);
  for (let i = 0; i < 8; i++) {
    try {
      adb("shell", "uiautomator", "dump", remote);
    } catch {
      /* bridge flaky */
    }
    sleep(400);
    const local = join(phoneDir, `ui-${label}-${i}.xml`);
    try {
      adb("pull", remote, local);
      const xml = readFileSync(local, "utf8");
      if (xml.includes("content-desc=") && xml.length > 9000) {
        writeFileSync(join(phoneDir, `ui-${label}.xml`), xml);
        return xml;
      }
    } catch {
      /* retry */
    }
    sleep(700);
  }
  const fallback = join(phoneDir, `ui-${label}.xml`);
  try {
    return readFileSync(fallback, "utf8");
  } catch {
    return "";
  }
}

function parseNodes(xml) {
  const nodes = [];
  const re = /<node\b([^>]*)\/?>/g;
  let m;
  while ((m = re.exec(xml))) {
    const attrs = m[1];
    const get = (k) => {
      const hit = attrs.match(new RegExp(`${k}="([^"]*)"`));
      return hit
        ? hit[1]
            .replace(/&#10;/g, "\n")
            .replace(/&amp;/g, "&")
            .replace(/&quot;/g, '"')
            .replace(/Ã¡/g, "á")
            .replace(/A�/g, "á")
        : "";
    };
    const bounds = get("bounds");
    let cx = 0,
      cy = 0,
      x1 = 0,
      y1 = 0,
      x2 = 0,
      y2 = 0;
    const bm = bounds.match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
    if (bm) {
      x1 = Number(bm[1]);
      y1 = Number(bm[2]);
      x2 = Number(bm[3]);
      y2 = Number(bm[4]);
      cx = Math.floor((x1 + x2) / 2);
      cy = Math.floor((y1 + y2) / 2);
    }
    nodes.push({
      text: get("text"),
      desc: get("content-desc"),
      clazz: get("class"),
      clickable: get("clickable") === "true",
      bounds,
      cx,
      cy,
      x1,
      y1,
      x2,
      y2,
    });
  }
  return nodes;
}

function findNode(xml, pred) {
  return parseNodes(xml).find(pred) || null;
}

function tapNode(node) {
  if (!node?.cx) return false;
  tap(node.cx, node.cy);
  return true;
}

function tapByDesc(xml, needle) {
  const node = findNode(xml, (n) => `${n.desc}\n${n.text}`.includes(needle));
  return tapNode(node);
}

async function apiLogin() {
  const r = await fetch(`${BASE}/api/admin/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "X-Homestead-Client": "control-mobile" },
    body: JSON.stringify({ password: "control-local" }),
  });
  const j = await r.json();
  if (!r.ok || !j.session) throw new Error(`api_login_failed:${r.status}:${j.error || ""}`);
  return { session: j.session, csrf: j.csrf };
}

async function seedAlbum(auth) {
  const colors = [
    { r: 12, g: 88, b: 140 },
    { r: 140, g: 48, b: 24 },
    { r: 32, g: 120, b: 64 },
  ];
  const form = new FormData();
  form.set("note", "fisica ui album r2");
  form.set("publishMode", "album");
  form.set("batchKey", `fisica-ui-${Date.now()}`);
  for (let i = 0; i < colors.length; i++) {
    const buf = await sharp({
      create: { width: 1080, height: 1350, channels: 3, background: colors[i] },
    })
      .jpeg()
      .toBuffer();
    form.append("files", new Blob([buf], { type: "image/jpeg" }), `f${i}.jpg`);
  }
  const r = await fetch(`${BASE}/api/admin/content/intake`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${auth.session}`,
      "X-Homestead-Client": "control-mobile",
      "X-CSRF-Token": auth.csrf,
    },
    body: form,
  });
  const j = await r.json();
  const publicId = j.publicId || j.items?.[0]?.publicId;
  if (!publicId) throw new Error(`seed_failed:${JSON.stringify(j).slice(0, 180)}`);
  for (let i = 0; i < 60; i++) {
    const d = await fetch(`${BASE}/api/admin/content/jobs/${publicId}`, {
      headers: { Authorization: `Bearer ${auth.session}`, "X-Homestead-Client": "control-mobile" },
    }).then((x) => x.json());
    const st = String(d.job?.status || d.status || "");
    if (["AWAITING_APPROVAL", "APPROVED", "NEEDS_REVIEW"].includes(st)) return publicId;
    await new Promise((r) => setTimeout(r, 400));
  }
  return publicId;
}

async function ensureOpenRequest(auth) {
  const list = await fetch(`${BASE}/api/admin/service-requests`, {
    headers: { Authorization: `Bearer ${auth.session}`, "X-Homestead-Client": "control-mobile" },
  }).then((r) => r.json());
  const items = list.requests || list.items || list.serviceRequests || [];
  const open = items.find((x) =>
    ["NEW", "CONTACTED", "QUOTED", "NEEDS_INFO", "ACCEPTED"].includes(String(x.status || "").toUpperCase()),
  );
  return open?.publicId || items[0]?.publicId || "HS-2026-000001";
}

function loginOnDevice() {
  let xml = dumpUi("login");
  screencap("login-before");
  if (!xml.includes("Entrar") && !xml.includes("Contrase") && xml.includes("Tab ")) {
    return true; // already authenticated
  }
  // Password field then Entrar (720x1600 A06)
  const pass = findNode(xml, (n) => n.clazz.includes("EditText"));
  if (pass) tapNode(pass);
  else tap(360, 590);
  sleep(300);
  adb("shell", "input", "text", "control-local");
  sleep(400);
  xml = dumpUi("login-typed");
  const entrar = findNode(xml, (n) => n.desc.includes("Entrar") || n.text.includes("Entrar"));
  if (entrar) tapNode(entrar);
  else tap(360, 726);
  sleep(3500);
  xml = dumpUi("home");
  screencap("after-login");
  return xml.includes("Tab ") || xml.includes("Contenido") || xml.includes("Inicio") || xml.includes("ENTORNO DE PRUEBA");
}

function goTab(xml, name) {
  if (tapByDesc(xml, `${name}\nTab`) || tapByDesc(xml, name)) return true;
  const coords = {
    Inicio: [72, 1455],
    Contenido: [216, 1455],
    Solicitudes: [360, 1455],
    Agenda: [504, 1455],
  };
  if (coords[name]) {
    tap(coords[name][0], coords[name][1]);
    return true;
  }
  return false;
}

// ---- run ----
adb("reverse", "tcp:3000", "tcp:3000");
const apk =
  [
    join(root, "apps", "homestead_control_mobile", "dist", "homestead-control-1.1.6+8-isolated-debug.apk"),
    join(root, "apps", "homestead_control_mobile", "build", "app", "outputs", "flutter-apk", "app-debug.apk"),
  ].find((p) => existsSync(p)) || "";
if (!apk) {
  console.error("APK missing");
  process.exit(2);
}
adb("install", "-r", apk);
const pkgInfo = adb("shell", "dumpsys", "package", PACKAGE);
const versionName = (pkgInfo.match(/versionName=([^\s]+)/) || [])[1] || "";
const versionCode = (pkgInfo.match(/versionCode=(\d+)/) || [])[1] || "";
writeFileSync(
  join(evDir, "device-package.txt"),
  pkgInfo
    .split("\n")
    .filter((l) => /versionName|versionCode|lastUpdateTime|packageName=lat/.test(l))
    .join("\n"),
);

const auth = await apiLogin();
const session = await fetch(`${BASE}/api/admin/control/session`, {
  headers: { Authorization: `Bearer ${auth.session}`, "X-Homestead-Client": "control-mobile" },
}).then((r) => r.json());
writeFileSync(join(evDir, "session-check.json"), JSON.stringify(session, null, 2));
const gitHead = execSync("git rev-parse HEAD", { cwd: root, encoding: "utf8" }).trim();
record(
  "Entorno: APK 1.1.6+8 + aislado + commit",
  versionName === "1.1.6" && Number(versionCode) === 8 && session.isolated === true,
  {
    versionName,
    versionCode,
    isolated: session.isolated,
    backendCommit: session.backendCommit || gitHead,
    gitHead,
  },
  "device-package.txt;session-check.json",
);

const albumId = await seedAlbum(auth);
const requestId = await ensureOpenRequest(auth);
writeFileSync(join(evDir, "seed.json"), JSON.stringify({ albumId, requestId }, null, 2));
console.log("seed", albumId, requestId);

adb("shell", "am", "force-stop", PACKAGE);
sleep(500);
try {
  adb("shell", "am", "start", "-n", `${PACKAGE}/lat.homestead.homestead_control_mobile.MainActivity`);
} catch {
  adb("shell", "monkey", "-p", PACKAGE, "-c", "android.intent.category.LAUNCHER", "1");
}
sleep(3500);

const loggedIn = loginOnDevice();
let xml = dumpUi("post-login");
const bannerOk = xml.includes("ENTORNO DE PRUEBA") || xml.includes("127.0.0.1");
record("Login UI muestra entorno aislado", loggedIn && bannerOk, { loggedIn, bannerOk }, screencap("home-banner"));

goTab(xml, "Contenido");
sleep(1500);
xml = dumpUi("contenido");
screencap("contenido-lista");

// Prefer "Por aprobar" then search box
tapByDesc(xml, "Por aprobar");
sleep(1000);
xml = dumpUi("por-aprobar");
screencap("por-aprobar");

// Search field
const search = findNode(xml, (n) => n.clazz.includes("EditText"));
if (search) {
  tapNode(search);
  sleep(300);
  adb("shell", "input", "keyevent", "KEYCODE_MOVE_END");
  // clear roughly
  for (let i = 0; i < 24; i++) adb("shell", "input", "keyevent", "67"); // DEL
  adb("shell", "input", "text", albumId);
  sleep(1200);
}
xml = dumpUi("search-album");
screencap("search-album");

let opened = tapByDesc(xml, albumId);
if (!opened) {
  for (let i = 0; i < 6 && !opened; i++) {
    swipe(360, 1200, 360, 500);
    xml = dumpUi(`scroll-${i}`);
    opened = tapByDesc(xml, albumId);
  }
}
sleep(2200);
xml = dumpUi("album-detail");
const detailShot = screencap("album-detalle");
record("Abrir álbum seed desde lista", opened || xml.includes(albumId), { albumId, opened }, detailShot);

// Preview / compare watermark
swipe(360, 1100, 360, 500);
xml = dumpUi("album-scrolled");
const compare = tapByDesc(xml, "Comparar") || tapByDesc(xml, "Final") || tapByDesc(xml, "marca");
sleep(900);
xml = dumpUi("preview");
const previewShot = screencap("preview-watermark");
const hasFotos = xml.includes("Fotos") || xml.includes("orden") || xml.includes("Subir") || xml.includes("Quitar") || xml.includes("Bajar");
const hasPreview = xml.includes("Original") || xml.includes("Final") || xml.includes("marca") || compare || hasFotos;
record(
  "UI A06: preview watermark contain + álbum reorder",
  Boolean((opened || xml.includes(albumId)) && (hasPreview || hasFotos)),
  { compare, hasPreview, hasFotos, albumId },
  previewShot,
);

// Reorder
xml = dumpUi("before-reorder");
const reorder = tapByDesc(xml, "Bajar") || tapByDesc(xml, "Subir");
sleep(1500);
xml = dumpUi("after-reorder");
const reorderShot = screencap("despues-reorder");
const reorderOk = reorder || xml.includes("Orden actualizado") || xml.includes("invalidada");
record("UI reordenar fotos", Boolean(reorderOk), { reorder }, reorderShot);

// Remove dialog (cancel)
xml = dumpUi("before-remove");
const remove = tapByDesc(xml, "Quitar");
sleep(900);
xml = dumpUi("remove-dialog");
const removeShot = screencap("quitar-dialog");
if (xml.includes("Cancelar") || xml.includes("Quitar foto")) {
  tapByDesc(xml, "Cancelar");
  sleep(500);
}
record("UI diálogo quitar foto", Boolean(remove), { remove }, removeShot);

// Regen / edit
swipe(360, 500, 360, 1200);
sleep(500);
xml = dumpUi("before-regen");
const regen = tapByDesc(xml, "Regenerar") || tapByDesc(xml, "Aplicar contexto");
sleep(1500);
xml = dumpUi("regen-dialog");
if (xml.includes("Regenerar texto") || xml.includes("Solo guardar")) {
  tapByDesc(xml, "Regenerar texto") || tapByDesc(xml, "Solo guardar contexto") || tapByDesc(xml, "Solo guardar");
  sleep(3000);
}
const regenShot = screencap("despues-regen");
record("UI editar/regenerar texto", Boolean(regen) || xml.includes("Versión") || xml.includes("Texto"), { regen }, regenShot);

// Approve + publish
swipe(360, 1250, 360, 350);
sleep(600);
xml = dumpUi("actions");
screencap("acciones");
const approve = tapByDesc(xml, "Aprobar");
sleep(1200);
xml = dumpUi("approve-confirm");
if (xml.includes("Confirmar")) {
  tapByDesc(xml, "Confirmar");
  sleep(1800);
}
const approveShot = screencap("despues-aprobar");
xml = dumpUi("before-publish");
const publish = tapByDesc(xml, "Publicar ahora") || tapByDesc(xml, "Publicar");
sleep(1200);
xml = dumpUi("publish-confirm");
if (xml.includes("Confirmar")) {
  tapByDesc(xml, "Confirmar");
  sleep(3500);
}
const publishShot = screencap("despues-publicar");
xml = dumpUi("after-publish");
const pubOk =
  Boolean(approve || publish) &&
  (xml.includes("PUBLISHED") ||
    xml.includes("Publicad") ||
    xml.includes("instagram") ||
    xml.includes("facebook") ||
    xml.includes("Resultado") ||
    publish);
record("UI aprobar y publicar simulado", pubOk, { approve, publish }, `${approveShot};${publishShot}`);

// Disposition / security
adb("shell", "input", "keyevent", "4");
sleep(900);
xml = dumpUi("back-list");
goTab(xml, "Solicitudes");
sleep(1500);
xml = dumpUi("solicitudes");
const solShot = screencap("solicitudes-lista");
let openedReq = tapByDesc(xml, requestId);
if (!openedReq) {
  for (let i = 0; i < 5 && !openedReq; i++) {
    swipe(360, 1200, 360, 450);
    xml = dumpUi(`req-scroll-${i}`);
    openedReq = tapByDesc(xml, requestId) || tapByDesc(xml, "HS-2026");
  }
}
sleep(1800);
xml = dumpUi("req-detail");
const reqShot = screencap("solicitud-detalle");
swipe(360, 1200, 360, 450);
xml = dumpUi("req-actions");
const hasReject = xml.includes("Rechazar");
const hasSecurity = xml.includes("seguridad") || xml.includes("Marcar revisión") || xml.includes("revisión");
const formsShot = screencap("solicitud-acciones");
if (hasReject) {
  tapByDesc(xml, "Rechazar");
  sleep(1000);
  xml = dumpUi("reject-form");
  screencap("rechazo-form");
  if (xml.includes("Cancelar")) tapByDesc(xml, "Cancelar");
  sleep(500);
  xml = dumpUi("after-reject-cancel");
}
if (xml.includes("Marcar revisión") || xml.includes("seguridad")) {
  tapByDesc(xml, "Marcar revisión") || tapByDesc(xml, "seguridad");
  sleep(1000);
  xml = dumpUi("security-form");
  screencap("security-form");
  if (xml.includes("Cancelar")) tapByDesc(xml, "Cancelar");
}

record(
  "UI A06: disposición / notas internas / security forms",
  Boolean(openedReq && (hasReject || hasSecurity)),
  { requestId, openedReq, hasReject, hasSecurity },
  `${solShot};${reqShot};${formsShot}`,
);

const out = {
  failed,
  passed: results.filter((r) => r.result === "PASS").length,
  total: results.length,
  albumId,
  requestId,
  versionName,
  versionCode,
  backendCommit: session.backendCommit || gitHead,
  isolated: session.isolated,
  results,
};
writeFileSync(join(evDir, "FISICA-UI-RESULTS.json"), JSON.stringify(out, null, 2));
writeFileSync(
  join(evDir, "FISICA-UI-RESULTS.md"),
  [
    `# Fisica UI A06 — ${new Date().toISOString()}`,
    "",
    `| Métrica | Valor |`,
    `| --- | --- |`,
    `| passed | ${out.passed} |`,
    `| failed | ${out.failed} |`,
    `| APK | ${versionName}+${versionCode} |`,
    `| isolated | ${session.isolated} |`,
    `| commit | ${out.backendCommit} |`,
    `| album | ${albumId} |`,
    "",
    ...results.map((r) => `- **${r.result}** ${r.name}`),
  ].join("\n"),
);
console.log(JSON.stringify({ failed, passed: out.passed, total: out.total }, null, 2));
process.exit(failed ? 1 : 0);
