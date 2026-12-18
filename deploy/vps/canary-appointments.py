#!/usr/bin/env python3
import hashlib
import hmac
import json
import sqlite3
import time
import urllib.request
import urllib.error
from datetime import datetime, timedelta, timezone
from pathlib import Path

DB = "/opt/apps/homestead/data/homestead.sqlite"
ENV = "/opt/apps/homestead/deploy/vps/.env"
BASE = "http://127.0.0.1:3091"
LEAD = "HS-TEST-APPT01"
APPT = "HA-cafecafe"
NOW = datetime.now(timezone(timedelta(hours=-5)))
DATE = (NOW + timedelta(days=1)).strftime("%Y-%m-%d")
TIME = "16:00"


def env_map():
    values = {}
    for line in Path(ENV).read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        values[key.strip()] = val.strip().strip('"')
    return values


def db():
    conn = sqlite3.connect(DB)
    conn.row_factory = sqlite3.Row
    return conn


def cleanup(conn):
    conn.execute("DELETE FROM revenue_appointment_notices WHERE appointment_id = ?", (APPT,))
    conn.execute("DELETE FROM revenue_appointments WHERE appointment_id = ?", (APPT,))
    conn.execute("DELETE FROM revenue_events WHERE lead_id = ?", (LEAD,))
    conn.execute("DELETE FROM revenue_leads WHERE lead_id = ?", (LEAD,))
    conn.execute("DELETE FROM revenue_customers WHERE phone = '+50760009999'")
    conn.commit()


def ensure_schema(conn):
    cols = [row[1] for row in conn.execute("PRAGMA table_info(revenue_appointments)")]
    if "version" not in cols:
        conn.execute("ALTER TABLE revenue_appointments ADD COLUMN version INTEGER NOT NULL DEFAULT 1")
    if "notes" not in cols:
        conn.execute("ALTER TABLE revenue_appointments ADD COLUMN notes TEXT NOT NULL DEFAULT ''")
    conn.execute(
        """CREATE TABLE IF NOT EXISTS revenue_appointment_notices (
        notice_key TEXT PRIMARY KEY,
        appointment_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        version INTEGER NOT NULL,
        sent_at TEXT NOT NULL
    )"""
    )
    conn.commit()


def seed(conn):
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    conn.execute(
        """INSERT INTO revenue_customers
        (created_at, name, phone, email, general_location, preferred_channel, source_first, source_last, do_not_contact, is_test)
        VALUES (?, 'TEST Calendar Cliente', '+50760009999', '', 'Ciudad de Panamá', '', 'TEST', 'TEST', 0, 1)""",
        (now,),
    )
    customer_id = conn.execute("SELECT id FROM revenue_customers WHERE phone = '+50760009999'").fetchone()[0]
    conn.execute(
        """INSERT INTO revenue_leads
        (lead_id, customer_id, created_at, updated_at, source, service_category, problem_summary, general_location, temperature, lead_score, pipeline_stage, next_action, is_test, dry_run)
        VALUES (?, ?, ?, ?, 'TEST', 'painting', 'TEST canary reparación y pintura', 'Ciudad de Panamá', 'WARM', 50, 'SITE_VISIT_NEEDED', 'PROGRAM_SITE_VISIT', 1, 1)""",
        (LEAD, customer_id, now, now),
    )
    conn.execute(
        """INSERT INTO revenue_appointments
        (appointment_id, lead_id, customer_id, date, start_time, service, status, created_at, version, notes)
        VALUES (?, ?, ?, ?, ?, 'painting', 'PROPOSED', ?, 1, 'TEST canary')""",
        (APPT, LEAD, customer_id, DATE, TIME, now),
    )
    conn.commit()


def request(path, method="GET", data=None, headers=None, cookie=None):
    body = None if data is None else json.dumps(data).encode()
    req = urllib.request.Request(BASE + path, data=body, method=method)
    req.add_header("Content-Type", "application/json")
    if cookie:
        req.add_header("Cookie", cookie)
    if headers:
        for key, value in headers.items():
            req.add_header(key, value)
    try:
        with urllib.request.urlopen(req, timeout=20) as res:
            raw = res.read().decode()
            return res.status, res.headers, raw
    except urllib.error.HTTPError as err:
        return err.code, err.headers, err.read().decode()


def main():
    values = env_map()
    password = values.get("ADMIN_PASSWORD", "")
    if not password:
        raise SystemExit("NO_ADMIN_PASSWORD")
    conn = db()
    ensure_schema(conn)
    cleanup(conn)
    seed(conn)

    anon_status, _, anon_body = request("/api/admin/appointments")
    print("ANON_API", anon_status)

    login_status, login_headers, login_body = request("/api/admin/login", "POST", {"password": password, "returnUrl": "/admin/citas"})
    cookie = login_headers.get("Set-Cookie", "").split(";")[0]
    print("LOGIN", login_status, "COOKIE", bool(cookie))

    list_status, _, list_body = request("/api/admin/appointments", cookie=cookie)
    print("AUTH_API", list_status, "HAS_TEST", APPT in list_body)

    citas_status, _, _ = request("/admin/citas", cookie=cookie)
    print("AUTH_PAGE", citas_status)

    confirm_status, _, confirm_body = request(f"/api/admin/appointments/{APPT}", "PATCH", {"action": "confirm"}, cookie=cookie)
    print("CONFIRM", confirm_status, confirm_body[:180])
    time.sleep(2)
    replay_status, _, replay_body = request(f"/api/admin/appointments/{APPT}", "PATCH", {"action": "confirm"}, cookie=cookie)
    print("REPLAY", replay_status, replay_body[:120])

    notices = conn.execute(
        "SELECT event_type, COUNT(*) n FROM revenue_appointment_notices WHERE appointment_id = ? GROUP BY event_type",
        (APPT,),
    ).fetchall()
    print("NOTICES", [dict(row) for row in notices])

    cancel_status, _, cancel_body = request(f"/api/admin/appointments/{APPT}", "PATCH", {"action": "cancel"}, cookie=cookie)
    print("CANCEL", cancel_status, cancel_body[:120])
    status = conn.execute("SELECT status FROM revenue_appointments WHERE appointment_id = ?", (APPT,)).fetchone()
    print("STATUS_AFTER_CANCEL", status[0] if status else None)

    cleanup(conn)
    leftover = conn.execute("SELECT COUNT(*) FROM revenue_appointments WHERE appointment_id = ?", (APPT,)).fetchone()[0]
    print("CLEANED", leftover == 0)

    reminder_canary(conn, values, cookie)
    print("CANARY_OK")


def scheduler_tick(secret):
    payload = {}
    ts = str(int(time.time()))
    body = "{}"
    sig = hmac.new(secret.encode(), f"{ts}.{body}".encode(), hashlib.sha256).hexdigest()
    return request(
        "/api/internal/content/scheduler-tick",
        "POST",
        payload,
        headers={
            "x-homestead-webhook-secret": secret,
            "x-homestead-timestamp": ts,
            "x-homestead-signature": sig,
        },
    )


def reminder_canary(conn, values, cookie):
    secret = values.get("N8N_HOMESTEAD_WEBHOOK_SECRET", "")
    if not secret:
        print("REMINDER_SKIP no_internal_secret")
        return
    cleanup(conn)
    soon = datetime.now(timezone(timedelta(hours=-5))) + timedelta(minutes=90)
    date = soon.strftime("%Y-%m-%d")
    time_hm = soon.strftime("%H:%M")
    seed(conn)
    conn.execute(
        "UPDATE revenue_appointments SET date = ?, start_time = ?, status = 'CONFIRMED' WHERE appointment_id = ?",
        (date, time_hm, APPT),
    )
    conn.commit()
    first = scheduler_tick(secret)
    print("TICK1", first[0], first[2][:220])
    time.sleep(1)
    second = scheduler_tick(secret)
    print("TICK2", second[0], second[2][:220])
    notices = conn.execute(
        "SELECT event_type, COUNT(*) n FROM revenue_appointment_notices WHERE appointment_id = ? GROUP BY event_type",
        (APPT,),
    ).fetchall()
    print("REMINDER_NOTICES", [dict(row) for row in notices])
    request(f"/api/admin/appointments/{APPT}", "PATCH", {"action": "cancel"}, cookie=cookie)
    third = scheduler_tick(secret)
    print("TICK_AFTER_CANCEL", third[0], third[2][:180])
    notices2 = conn.execute(
        "SELECT event_type, COUNT(*) n FROM revenue_appointment_notices WHERE appointment_id = ? GROUP BY event_type",
        (APPT,),
    ).fetchall()
    print("NOTICES_AFTER_CANCEL", [dict(row) for row in notices2])
    cleanup(conn)
    print("REMINDER_CLEANED")


if __name__ == "__main__":
    import sys
    if "reminder" in sys.argv:
        values = env_map()
        conn = db()
        ensure_schema(conn)
        login_status, login_headers, _ = request(
            "/api/admin/login",
            "POST",
            {"password": values["ADMIN_PASSWORD"], "returnUrl": "/admin/citas"},
        )
        cookie = login_headers.get("Set-Cookie", "").split(";")[0]
        reminder_canary(conn, values, cookie)
    else:
        main()
