#!/usr/bin/env python3
import sqlite3
import time

pid = "HS-2026-%06d" % (int(time.time()) % 100000)
open("/tmp/wave-b-n8n-pid", "w").write(pid)
iso = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(time.time() - 20 * 60))
con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
con.execute(
    "INSERT INTO service_requests (public_id, created_at, updated_at, name, phone, email, property, service, message, photos_json, status) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    (pid, iso, iso, "Canario n8n down", "60001111", "servicios@homestead.lat", "apartment", "ac", "WAVE-B-TEST n8n down", "[]", "NEW"),
)
con.commit()
con.close()
print("INSERTED", pid)
