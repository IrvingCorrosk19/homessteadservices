#!/usr/bin/env node
/**
 * Read-only turn inspection for HS-2026-000141 via better-sqlite3 if present,
 * else via sqlite3 CLI.
 */
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";

const phoneRe = /\b(?:\+?\d{1,3}[\s-]?)?\d{3,4}[\s-]?\d{4}\b/g;
function scrub(s) {
  if (typeof s !== "string") return s;
  return s.replace(phoneRe, "[phone]").slice(0, 600);
}

const dbCandidates = ["/data/homestead.sqlite", "/app/data/homestead.sqlite", process.env.SQLITE_PATH].filter(Boolean);
const db = dbCandidates.find((p) => existsSync(p));
if (!db) {
  console.log(JSON.stringify({ error: "db_not_found", tried: dbCandidates }));
  process.exit(1);
}

function q(sql) {
  const out = execSync(`sqlite3 -json ${JSON.stringify(db)} ${JSON.stringify(sql)}`, {
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  if (!out.trim()) return [];
  return JSON.parse(out);
}

const tables = q(
  "SELECT name FROM sqlite_master WHERE type='table' AND (name LIKE '%turn%' OR name LIKE 'concierge%') ORDER BY name",
);
console.log("tables", tables.map((t) => t.name));

let convId = null;
try {
  const sr = q("SELECT conversation_id FROM service_requests WHERE public_id='HS-2026-000141' LIMIT 1");
  convId = sr[0]?.conversation_id || null;
} catch {}
if (!convId) {
  const c = q(
    "SELECT id FROM concierge_conversations WHERE state_json LIKE '%HS-2026-000141%' ORDER BY updated_at DESC LIMIT 1",
  );
  convId = c[0]?.id || null;
}
console.log("conversation_id", convId);

if (!convId) process.exit(0);

for (const t of tables.map((x) => x.name)) {
  if (!/turn/i.test(t)) continue;
  try {
    const rows = q(`SELECT * FROM ${t} WHERE conversation_id='${convId}' ORDER BY rowid DESC LIMIT 15`);
    const cleaned = rows.map((r) => {
      const o = {};
      for (const [k, v] of Object.entries(r)) o[k] = scrub(v);
      return o;
    });
    console.log(JSON.stringify({ table: t, count: cleaned.length, rows: cleaned }, null, 2).slice(0, 15000));
  } catch (e) {
    console.log("skip", t, String(e).slice(0, 120));
  }
}
