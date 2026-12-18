#!/bin/sh
set -eu
COOKIE_JAR=/tmp/hs-dbg-cookies.txt
rm -f "$COOKIE_JAR"
BASE=http://127.0.0.1:3091

say() {
  msg=$1
  resp=$(curl -sS -m 60 -c "$COOKIE_JAR" -b "$COOKIE_JAR" \
    -H 'content-type: application/json' \
    -H "origin: $BASE" \
    -X POST "$BASE/api/concierge/chat" \
    --data-binary "{\"message\":$(python3 -c "import json,sys; print(json.dumps(sys.argv[1]))" "$msg")}")
  echo "U: $msg"
  echo "$resp" | python3 -c 'import sys,json; d=json.load(sys.stdin); print("A:", (d.get("reply") or "")[:220]); print("lead:", d.get("leadId"), "turn:", (d.get("turnId") or "")[:8], "exec:", d.get("n8nExecutionId"))'
}

say "Hola"
say "Tengo una fuga de agua en el baño debajo del lavamanos"
say "Me llamo Nora DebugUpsert, teléfono 65558801, estoy en San Francisco"
say "sí, regístrala"
say "sí"

# Dump last route via internal if possible — inspect DB tables
docker exec homestead_web node <<'NODE'
const Database = require("better-sqlite3");
const fs = require("fs");
const candidates = [
  "/app/data/homestead.sqlite",
  "/data/homestead.sqlite",
  "/app/data/data.sqlite",
];
for (const p of candidates) {
  if (!fs.existsSync(p)) continue;
  const db = new Database(p, { readonly: true });
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
  console.log("DB", p, "tables", tables.slice(0, 30).join(","));
  const convTable = tables.find((t) => /conv/i.test(t));
  if (convTable) {
    const cols = db.prepare(`PRAGMA table_info(${convTable})`).all().map((c) => c.name);
    console.log("conv_cols", cols.join(","));
    const orderCol = cols.includes("updated_at") ? "updated_at" : cols.includes("updatedAt") ? "updatedAt" : "rowid";
    const stateCol = cols.find((c) => /state/i.test(c)) || cols.find((c) => /json/i.test(c));
    const idCol = cols.includes("id") ? "id" : cols[0];
    const row = db.prepare(`SELECT * FROM ${convTable} ORDER BY ${orderCol} DESC LIMIT 1`).get();
    console.log("row_keys", Object.keys(row || {}));
    const stRaw = stateCol ? row[stateCol] : null;
    if (stRaw) {
      const st = typeof stRaw === "string" ? JSON.parse(stRaw) : stRaw;
      console.log(
        JSON.stringify(
          {
            id: row[idCol],
            problem: st.problem,
            service: st.primaryService || st.service,
            phone: st.phone,
            contactStatus: st.contactStatus,
            location: st.location,
            name: st.name,
            activeLeadId: st.activeLeadId,
          },
          null,
          2,
        ),
      );
    }
  }
  db.close();
}
NODE

echo "--- upsert tool logs ---"
docker logs homestead_web --since 2m 2>&1 | grep -E 'upsert_request|not_authorized|tool_ready|CREATE_REQUEST|persist|CONCIERGE_INTERNAL' | tail -50
