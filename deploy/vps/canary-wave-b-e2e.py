#!/usr/bin/env python3
"""Wave B remaining E2E. No secrets printed."""
import json
import sqlite3
import time
import urllib.error
import urllib.request
from pathlib import Path

DB = "/opt/apps/homestead/data/homestead.sqlite"
ENV = "/opt/apps/homestead/deploy/vps/.env"
BASE = "http://127.0.0.1:3091"


def env_map():
    values = {}
    for line in Path(ENV).read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        values[key.strip()] = val.strip().strip('"')
    return values


def headers(secret, extra=None):
    out = {
        "Content-Type": "application/json",
        "X-Homestead-Timestamp": str(int(time.time())),
        "X-Homestead-Webhook-Secret": secret,
    }
    if extra:
        out.update(extra)
    return out


def post(path, payload, hdrs):
    raw = json.dumps(payload).encode()
    req = urllib.request.Request(BASE + path, data=raw, method="POST")
    for key, value in hdrs.items():
        req.add_header(key, value)
    try:
        with urllib.request.urlopen(req, timeout=40) as res:
            return res.status, json.loads(res.read().decode() or "{}")
    except urllib.error.HTTPError as err:
        body = err.read().decode() if err.fp else ""
        try:
            parsed = json.loads(body) if body else {}
        except Exception:
            parsed = {}
        return err.code, parsed


def get(path, hdrs):
    req = urllib.request.Request(BASE + path, method="GET")
    for key, value in hdrs.items():
        req.add_header(key, value)
    with urllib.request.urlopen(req, timeout=20) as res:
        return res.status, json.loads(res.read().decode() or "{}")


def report(name, ok, detail=""):
    print(f"{name}: {'PASS' if ok else 'FAIL'} {detail}".strip())
    return 0 if ok else 1


def main():
    values = env_map()
    secret = values.get("N8N_HOMESTEAD_WEBHOOK_SECRET") or ""
    tg = values.get("TELEGRAM_WEBHOOK_SECRET") or ""
    admin = (values.get("HOMESTEAD_TELEGRAM_ADMIN_CHAT_IDS") or "").split(",")[0].strip()
    failed = 0
    hdrs = headers(secret)

    con = sqlite3.connect(DB)
    today = con.execute(
        "SELECT date, COUNT(*) FROM revenue_appointments WHERE status IN ('REQUESTED','PROPOSED','CONFIRMED','RESCHEDULED') GROUP BY date"
    ).fetchall()
    print("APPT_BY_DATE", today)
    ymd = time.strftime("%Y-%m-%d")
    db_today = con.execute(
        "SELECT COUNT(*) FROM revenue_appointments a JOIN revenue_leads l ON l.lead_id=a.lead_id WHERE a.date=? AND a.status IN ('REQUESTED','PROPOSED','CONFIRMED','RESCHEDULED') AND l.is_test=0",
        (ymd,),
    ).fetchone()[0]
    con.close()
    status, lists = get("/api/internal/ops/lists?kind=appointments", hdrs)
    api_n = len(lists.get("rows") or []) if status == 200 else -1
    print("AGENDA_API_YMD", (lists.get("ymd") if status == 200 else None), "API", api_n, "DB_UTC_TODAY", db_today)
    failed += report("AGENDA_LIST", status == 200)

    status, summary = get("/api/internal/ops/summary", hdrs)
    snap = summary.get("summary") or {}
    failed += report("SUMMARY_NO_REVENUE", "$" not in json.dumps(snap))

    uid = int(time.time() * 1000) % 1000000000
    denied = post(
        "/api/internal/content/telegram-update",
        {
            "body": {
                "update_id": uid,
                "message": {"message_id": 1, "chat": {"id": 999000111}, "from": {"id": 999000111}, "text": "/homestead"},
            }
        },
        headers(secret, {"X-Telegram-Bot-Api-Secret-Token": tg}),
    )
    failed += report("UNAUTH_DENIED_FLAG", denied[0] == 200 and denied[1].get("denied") is True, str(denied[1]))

    cb = post(
        "/api/internal/content/telegram-update",
        {
            "body": {
                "update_id": uid + 1,
                "callback_query": {
                    "id": "1",
                    "from": {"id": 999000111},
                    "message": {"message_id": 2, "chat": {"id": 999000111}},
                    "data": "cc:d:HS-2026-000036",
                },
            }
        },
        headers(secret, {"X-Telegram-Bot-Api-Secret-Token": tg}),
    )
    failed += report("UNAUTH_CALLBACK", cb[0] == 200 and cb[1].get("denied") is True, str(cb[1]))

    admin_id = int(admin) if admin.lstrip("-").isdigit() else admin
    home = post(
        "/api/internal/content/telegram-update",
        {
            "body": {
                "update_id": uid + 2,
                "message": {
                    "message_id": 3,
                    "chat": {"id": admin_id},
                    "from": {"id": admin_id},
                    "text": "/homestead",
                },
            }
        },
        headers(secret, {"X-Telegram-Bot-Api-Secret-Token": tg}),
    )
    failed += report("ADMIN_HOMESTEAD", home[0] == 200 and home[1].get("ok") is True and not home[1].get("denied"), str(home[1]))

    stale = post("/api/internal/ops/action", {"action": "contacted", "entityId": "HS-2026-000036"}, hdrs)
    already = (stale[1].get("already") is True) or (stale[1].get("status") == "already_updated")
    failed += report("STALE_CONTACTED_IDEMPOTENT", stale[0] == 200 and already, str(stale[1]))

    iso = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(time.time() - 40 * 60))
    public_id = f"HS-2026-{int(time.time()) % 100000:06d}"
    con = sqlite3.connect(DB)
    con.execute(
        "INSERT INTO service_requests (public_id, created_at, updated_at, name, phone, email, property, service, message, photos_json, status) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        (public_id, iso, iso, "Canario SLA B", "60001111", "servicios@homestead.lat", "apartment", "ac", "WAVE-B-TEST sla backdated", "[]", "NEW"),
    )
    con.commit()
    con.close()
    time.sleep(0.5)
    post("/api/internal/ops/action", {"action": "tick"}, hdrs)
    con = sqlite3.connect(DB)
    sla = con.execute("SELECT sla_first_alerted_at FROM service_requests WHERE public_id=?", (public_id,)).fetchone()
    box = con.execute("SELECT status FROM automation_outbox WHERE idempotency_key=?", (f"sla.first:{public_id}",)).fetchone()
    con.close()
    failed += report("SLA_FIRST_BACKDATED", bool(sla and sla[0]) and bool(box), f"sla={sla} box={box}")
    post("/api/internal/ops/action", {"action": "tick"}, hdrs)
    con = sqlite3.connect(DB)
    n = con.execute("SELECT COUNT(*) FROM automation_outbox WHERE idempotency_key=?", (f"sla.first:{public_id}",)).fetchone()[0]
    con.close()
    failed += report("SLA_FIRST_ONCE", n == 1, str(n))

    iso2 = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(time.time() - 40 * 60))
    con = sqlite3.connect(DB)
    con.execute("UPDATE service_requests SET sla_first_alerted_at=?, created_at=? WHERE public_id=?", (iso2, iso2, public_id))
    con.commit()
    con.close()
    time.sleep(0.5)
    post("/api/internal/ops/action", {"action": "tick"}, hdrs)
    con = sqlite3.connect(DB)
    esc = con.execute("SELECT sla_escalated_at FROM service_requests WHERE public_id=?", (public_id,)).fetchone()
    esc_box = con.execute("SELECT COUNT(*) FROM automation_outbox WHERE idempotency_key=?", (f"sla.escalation:{public_id}",)).fetchone()[0]
    con.close()
    failed += report("SLA_ESCALATION_ONCE", bool(esc and esc[0]) and esc_box == 1, f"esc={esc} n={esc_box}")

    print("WAVE_B_E2E", "PASS" if failed == 0 else "FAIL", failed)


if __name__ == "__main__":
    main()
