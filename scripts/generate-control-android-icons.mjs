/**
 * Generate Homestead Control Android launcher assets from the official logo.
 * Source: public/images/homesteadservices.png
 */
import { mkdirSync, copyFileSync, writeFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const logoPath = join(root, "public/images/homesteadservices.png");
const flutterAssets = join(root, "apps/homestead_control_mobile/assets/branding");
const androidRes = join(root, "apps/homestead_control_mobile/android/app/src/main/res");

const CREAM = { r: 247, g: 241, b: 232, alpha: 1 };
const NAVY = { r: 11, g: 31, b: 51, alpha: 1 };

const dens = [
  { name: "mdpi", size: 48 },
  { name: "hdpi", size: 72 },
  { name: "xhdpi", size: 96 },
  { name: "xxhdpi", size: 144 },
  { name: "xxxhdpi", size: 192 },
];

async function extractSymbol(logo) {
  const meta = await sharp(logo).ensureAlpha().metadata();
  const w = meta.width || 1024;
  const h = meta.height || 1024;
  // Official mark: symbol is the upper band; text sits below.
  const cropH = Math.min(h, Math.max(1, Math.round(h * 0.55)));
  const cropped = await sharp(logo)
    .ensureAlpha()
    .extract({ left: 0, top: 0, width: w, height: cropH })
    .png()
    .toBuffer();
  try {
    return await sharp(cropped).trim({ threshold: 24 }).png().toBuffer();
  } catch {
    return cropped;
  }
}

async function solid(size, color) {
  return sharp({
    create: { width: size, height: size, channels: 4, background: color },
  })
    .png()
    .toBuffer();
}

/** Adaptive foreground: 1080 canvas, symbol ~62% (safe zone for circle/squircle). */
async function adaptiveForeground(symbol, size = 1080) {
  const inner = Math.round(size * 0.62);
  const resized = await sharp(symbol)
    .resize({ width: inner, height: inner, fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  const meta = await sharp(resized).metadata();
  const rw = meta.width || inner;
  const rh = meta.height || inner;
  const left = Math.round((size - rw) / 2);
  const top = Math.round((size - rh) / 2);
  return sharp({
    create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([{ input: resized, left, top }])
    .png()
    .toBuffer();
}

/** Legacy mipmap: cream rounded-square look via solid cream + centered symbol. */
async function legacyIcon(symbol, size) {
  const pad = Math.round(size * 0.18);
  const inner = size - pad * 2;
  const resized = await sharp(symbol)
    .resize({ width: inner, height: inner, fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  const meta = await sharp(resized).metadata();
  const rw = meta.width || inner;
  const rh = meta.height || inner;
  const left = Math.round((size - rw) / 2);
  const top = Math.round((size - rh) / 2);
  return sharp({
    create: { width: size, height: size, channels: 4, background: CREAM },
  })
    .composite([{ input: resized, left, top }])
    .png()
    .toBuffer();
}

/** Monochrome for Android 13 themed icons: white glyph on transparent. */
async function monochrome(symbol, size = 1080) {
  const fg = await adaptiveForeground(symbol, size);
  // Flatten to alpha mask then paint white
  const { data, info } = await sharp(fg)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    // Any non-transparent pixel → white with same alpha (threshold soft edges)
    const on = a > 20 ? 255 : 0;
    out[i] = 255;
    out[i + 1] = 255;
    out[i + 2] = 255;
    out[i + 3] = on ? a : 0;
  }
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } })
    .png()
    .toBuffer();
}

async function previewMasks(fg, bg) {
  const size = 512;
  const f = await sharp(fg).resize(size, size).png().toBuffer();
  const b = await sharp(bg).resize(size, size).png().toBuffer();
  const composed = await sharp(b).composite([{ input: f }]).png().toBuffer();

  // Circular crop preview
  const circleSvg = Buffer.from(
    `<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="white"/></svg>`,
  );
  const circle = await sharp(composed)
    .composite([{ input: await sharp(circleSvg).png().toBuffer(), blend: "dest-in" }])
    .png()
    .toBuffer();

  // Rounded square (~Android squircle approximation)
  const r = Math.round(size * 0.22);
  const roundSvg = Buffer.from(
    `<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${r}" ry="${r}" fill="white"/></svg>`,
  );
  const rounded = await sharp(composed)
    .composite([{ input: await sharp(roundSvg).png().toBuffer(), blend: "dest-in" }])
    .png()
    .toBuffer();

  return { composed, circle, rounded };
}

async function main() {
  mkdirSync(flutterAssets, { recursive: true });
  mkdirSync(join(androidRes, "mipmap-anydpi-v26"), { recursive: true });
  mkdirSync(join(androidRes, "drawable"), { recursive: true });
  mkdirSync(join(androidRes, "values"), { recursive: true });

  const logo = await sharp(logoPath).png().toBuffer();
  const meta = await sharp(logo).metadata();
  console.log("logo", meta.width, "x", meta.height);

  // Flutter assets: full logo + symbol
  copyFileSync(logoPath, join(flutterAssets, "homestead-logo-full.png"));
  const symbol = await extractSymbol(logo);
  await sharp(symbol).png().toFile(join(flutterAssets, "homestead-mark.png"));

  const fg = await adaptiveForeground(symbol, 1080);
  const bg = await solid(1080, CREAM);
  const mono = await monochrome(symbol, 1080);

  await sharp(fg).png().toFile(join(androidRes, "drawable/ic_launcher_foreground.png"));
  await sharp(bg).png().toFile(join(androidRes, "drawable/ic_launcher_background.png"));
  await sharp(mono).png().toFile(join(androidRes, "drawable/ic_launcher_monochrome.png"));

  // Also as mipmap-xxxhdpi references sometimes expected — keep drawable refs in XML
  for (const d of dens) {
    const dir = join(androidRes, `mipmap-${d.name}`);
    mkdirSync(dir, { recursive: true });
    const icon = await legacyIcon(symbol, d.size);
    await sharp(icon).png().toFile(join(dir, "ic_launcher.png"));
    // Adaptive layers also in mipmap for some OEMs
    await sharp(fg).resize(d.size * 2, d.size * 2).png().toFile(join(dir, "ic_launcher_foreground.png"));
    await sharp(bg).resize(d.size * 2, d.size * 2).png().toFile(join(dir, "ic_launcher_background.png"));
  }

  // Splash centered logo (full wordmark, modest size)
  const splashLogo = await sharp(logo)
    .resize({ width: 512, fit: "inside" })
    .png()
    .toFile(join(androidRes, "drawable/splash_logo.png"));
  console.log("splash", splashLogo);

  const previews = await previewMasks(fg, bg);
  const previewDir = join(root, "docs/auditoria-homestead-app/evidence/a06-branding");
  mkdirSync(previewDir, { recursive: true });
  await sharp(previews.composed).png().toFile(join(previewDir, "icon-composed-square.png"));
  await sharp(previews.circle).png().toFile(join(previewDir, "icon-preview-circle.png"));
  await sharp(previews.rounded).png().toFile(join(previewDir, "icon-preview-rounded.png"));
  await sharp(symbol).png().toFile(join(previewDir, "symbol-extracted.png"));
  await sharp(mono).resize(512, 512).png().toFile(join(previewDir, "icon-monochrome.png"));

  writeFileSync(
    join(androidRes, "mipmap-anydpi-v26/ic_launcher.xml"),
    `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/ic_launcher_background"/>
    <foreground android:drawable="@drawable/ic_launcher_foreground"/>
    <monochrome android:drawable="@drawable/ic_launcher_monochrome"/>
</adaptive-icon>
`,
  );
  writeFileSync(
    join(androidRes, "mipmap-anydpi-v26/ic_launcher_round.xml"),
    `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/ic_launcher_background"/>
    <foreground android:drawable="@drawable/ic_launcher_foreground"/>
    <monochrome android:drawable="@drawable/ic_launcher_monochrome"/>
</adaptive-icon>
`,
  );

  console.log("done");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
