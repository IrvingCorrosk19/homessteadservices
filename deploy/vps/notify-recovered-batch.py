#!/usr/bin/env python3
"""Notify operator of recovered independent proposals. No publish. No secret prints."""
import json
import sqlite3
import urllib.request
from pathlib import Path

con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
rows = list(
    con.execute(
        """
        SELECT public_id, status, recommended_publish_at
        FROM content_jobs
        WHERE photo_batch_id = 'HB-2026-000001'
        ORDER BY public_id
        """
    )
)
print("=== recovered slots ===")
for row in rows:
    print(row[0], row[1], row[2] or "-")
print("=== live publications ===")
for row in con.execute(
    "SELECT public_id, platform, status, dry_run FROM content_publications WHERE dry_run=0 ORDER BY id DESC LIMIT 8"
):
    print(row)

env = Path("/opt/apps/homestead/deploy/vps/.env").read_text(encoding="utf-8", errors="replace")
token = ""
for line in env.splitlines():
    if line.startswith("TELEGRAM_BOT_TOKEN="):
        token = line.split("=", 1)[1].strip().strip('"').strip("'")
chat_id = con.execute(
    "SELECT telegram_chat_id FROM content_jobs WHERE public_id='HC-2026-000029'"
).fetchone()[0]
ids = [row[0] for row in rows]
text = "\n".join(
    [
        "Recibí 6 fotografías del álbum.",
        "1 ya estaba publicada (HC-2026-000018). No la volví a publicar.",
        "Las otras 5 son propuestas independientes:",
        "",
        *[f"{i}. {public_id}" for i, public_id in enumerate(ids, start=1)],
        "",
        "El publicador no publica carruseles (1 imagen por pieza). No cambié tu elección.",
        "Puedes aprobar una por una o el lote de estas versiones.",
        "Publicar ahora es una acción explícita sobre UNA pieza.",
    ]
)
keyboard = {
    "inline_keyboard": [
        [{"text": "✅ APROBAR LOTE", "callback_data": "cs:bt:HB-2026-000001:ok"}],
        [{"text": "PUBLICAR UNA AHORA", "callback_data": "cs:bt:HB-2026-000001:nowpick"}],
        [{"text": "AGRUPAR CARRUSEL (no publicable)", "callback_data": "cs:bt:HB-2026-000001:car"}],
    ]
}
body = json.dumps({"chat_id": chat_id, "text": text, "reply_markup": keyboard}).encode()
req = urllib.request.Request(
    f"https://api.telegram.org/bot{token}/sendMessage",
    data=body,
    headers={"Content-Type": "application/json"},
)
with urllib.request.urlopen(req, timeout=30) as response:
    payload = json.loads(response.read().decode())
print("telegram_ok", bool(payload.get("ok")))
