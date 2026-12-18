#!/usr/bin/env python3
"""Read-only forensic dump + controlled AUDIT-CHATBOT-TEST. Does not modify app code."""
import json
import sqlite3
import time
import urllib.error
import urllib.request
from http.cookiejar import CookieJar
from pathlib import Path

DB = "/opt/apps/homestead/data/homestead.sqlite"
ENV = "/opt/apps/homestead/deploy/vps/.env"
BASE = "http://127.0.0.1:3091"
SAFE_ENV = [
    "OPENAI_TEXT_MODEL",
    "OPENAI_IMAGE_MODEL",
    "OPENAI_CONCIERGE_MODEL",
    "AI_CONCIERGE_ENABLED",
    "AI_CONCIERGE_DRY_RUN",
    "AI_CONCIERGE_CREATE_LEADS",
    "REVENUE_ENGINE_ENABLED",
    "REVENUE_ENGINE_DRY_RUN",
    "APPOINTMENT_REMINDER_ENABLED",
    "APPOINTMENT_REMINDER_OFFSETS",
    "HOMESTEAD_TIMEZONE",
    "CONTENT_TIMEZONE",
    "CONTENT_MODE",
    "CONTENT_DRY_RUN",
]


def env_map():
    values = {}
    for line in Path(ENV).read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        values[key.strip()] = val.strip().strip('"')
    return values


def dump_env(values):
    print("=== ENV FLAGS (no secrets) ===")
    for key in SAFE_ENV:
        raw = values.get(key, "")
        if key.endswith("KEY") or "SECRET" or "PASS" in key or "TOKEN" in key:
            pass
        print(f"{key}={raw if raw != '' else '<empty-default>'}")
    print("OPENAI_API_KEY_SET", bool(values.get("OPENAI_API_KEY")))
    print("SMTP_PASS_SET", bool(values.get("SMTP_PASS")))
    print("N8N_WEBHOOK_SET", bool(values.get("N8N_HOMESTEAD_WEBHOOK_URL")))
    print("TELEGRAM_BOT_SET", bool(values.get("TELEGRAM_BOT_TOKEN")))
    print("ADMIN_PASSWORD_SET", bool(values.get("ADMIN_PASSWORD")))


def dump_db():
    conn = sqlite3.connect(DB)
    conn.row_factory = sqlite3.Row
    print("=== SQLITE TABLES ===")
    tables = [r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")]
    print(tables)
    counts = {}
    for name in tables:
        try:
            counts[name] = conn.execute(f"SELECT COUNT(*) FROM {name}").fetchone()[0]
        except Exception as exc:
            counts[name] = str(exc)
    print("COUNTS", json.dumps(counts))
    print("=== APPOINTMENTS ===")
    rows = conn.execute(
        "SELECT appointment_id, lead_id, date, start_time, status, service FROM revenue_appointments"
    ).fetchall()
    print("APPOINTMENT_ROWS", [dict(r) for r in rows])
    print("=== LEADS WITH PREFERENCE (sanitized) ===")
    prefs = conn.execute(
        """SELECT lead_id, source, service_category, pipeline_stage,
                  preferred_date, preferred_time_window, is_test
           FROM revenue_leads
           WHERE preferred_date != '' OR preferred_time_window != ''
           ORDER BY updated_at DESC LIMIT 20"""
    ).fetchall()
    print("PREFERENCE_LEADS", [dict(r) for r in prefs])
    print("=== SERVICE REQUESTS SOURCES (no PII) ===")
    src = conn.execute(
        """SELECT public_id, service, substr(message,1,80) as msg_head, created_at
           FROM service_requests ORDER BY id DESC LIMIT 8"""
    ).fetchall()
    print("RECENT_REQUESTS", [dict(r) for r in src])
    print("=== CONCIERGE ===")
    print("CONVERSATIONS", conn.execute("SELECT COUNT(*) FROM concierge_conversations").fetchone()[0])
    print("MESSAGES", conn.execute("SELECT COUNT(*) FROM concierge_messages").fetchone()[0])
    print("USAGE_ROWS", conn.execute("SELECT COUNT(*) FROM concierge_usage").fetchone()[0])
    usage = conn.execute(
        "SELECT COALESCE(SUM(prompt_tokens),0), COALESCE(SUM(completion_tokens),0) FROM concierge_usage"
    ).fetchone()
    print("USAGE_TOKENS", {"prompt": usage[0], "completion": usage[1]})
    conn.close()


class Chat:
    def __init__(self):
        self.cookie = ""

    def call(self, payload, method="POST"):
        body = json.dumps(payload).encode() if method == "POST" else None
        req = urllib.request.Request(BASE + "/api/concierge/chat", data=body, method=method)
        if method == "POST":
            req.add_header("Content-Type", "application/json")
        if self.cookie:
            req.add_header("Cookie", self.cookie)
        try:
            with urllib.request.urlopen(req, timeout=45) as res:
                set_cookie = res.headers.get("Set-Cookie", "")
                if "hs_cid=" in set_cookie:
                    self.cookie = set_cookie.split(";")[0]
                return res.status, json.loads(res.read().decode())
        except urllib.error.HTTPError as err:
            raw = err.read().decode()
            try:
                parsed = json.loads(raw)
            except Exception:
                parsed = {"raw": raw[:300]}
            return err.code, parsed

    def say(self, message):
        status, data = self.call({"message": message})
        reply = data.get("reply") if isinstance(data, dict) else data
        lead = data.get("leadId") if isinstance(data, dict) else None
        print(f"USER: {message}")
        print(f"BOT[{status}]: {reply}")
        print(f"LEAD: {lead} next={data.get('nextAction') if isinstance(data, dict) else None}")
        print("---")
        time.sleep(0.4)
        return data


def scenarios():
    print("=== SCENARIO A Hola ===")
    a = Chat()
    a.call({"event": "CHAT_STARTED"})
    a.say("Hola")

    print("=== SCENARIO B AC ===")
    b = Chat()
    b.call({"event": "CHAT_STARTED"})
    b.say("Mi aire acondicionado no está enfriando.")

    print("=== SCENARIO C plumbing ===")
    c = Chat()
    c.call({"event": "CHAT_STARTED"})
    c.say("Tengo una fuga debajo del fregador.")

    print("=== SCENARIO D paint ===")
    d = Chat()
    d.call({"event": "CHAT_STARTED"})
    d.say("Necesito pintar mi apartamento.")

    print("=== SCENARIO E cost ===")
    e = Chat()
    e.call({"event": "CHAT_STARTED"})
    e.say("¿Cuánto cuesta?")

    print("=== SCENARIO F no email ===")
    f = Chat()
    f.call({"event": "CHAT_STARTED"})
    f.say("Necesito reparación eléctrica. No voy a dar mi email.")

    print("=== SCENARIO G phone only ===")
    g = Chat()
    g.call({"event": "CHAT_STARTED"})
    g.say("Se dañó la cerradura de la puerta.")
    g.say("60001")

    print("=== SCENARIO H topic change ===")
    h = Chat()
    h.call({"event": "CHAT_STARTED"})
    h.say("El aire no enfría.")
    h.say("Mejor olvida el aire, ahora es una fuga de agua.")

    print("=== SCENARIO I typos ===")
    i = Chat()
    i.call({"event": "CHAT_STARTED"})
    i.say("mi aire no enfria y bota agua")

    print("=== SCENARIO J booking ===")
    j = Chat()
    j.call({"event": "CHAT_STARTED"})
    j.say("Necesito mantenimiento del aire.")
    j.say("¿Pueden venir mañana a las 3?")


def persistence_test():
    print("=== AUDIT-CHATBOT-TEST PERSISTENCE ===")
    t = Chat()
    t.call({"event": "CHAT_STARTED"})
    print("COOKIE", bool(t.cookie))
    t.say("Necesito mantenimiento del aire. AUDIT-CHATBOT-TEST")
    t.say("Estoy en Ciudad de Panamá")
    t.say("60001111")
    t.say("¿Pueden venir mañana a las 3?")
    t.say("Mañana a las 3 PM")
    print("=== REFRESH GET ===")
    status, data = t.call({}, method="GET")
    msgs = data.get("messages") if isinstance(data, dict) else []
    print("GET_STATUS", status, "MSG_COUNT", len(msgs) if isinstance(msgs, list) else msgs)
    if isinstance(msgs, list):
        print("GET_ROLES", [m.get("role") for m in msgs])


def after_db():
    conn = sqlite3.connect(DB)
    conn.row_factory = sqlite3.Row
    print("=== AFTER TEST DB ===")
    reqs = conn.execute(
        "SELECT public_id, service, substr(message,1,160) msg FROM service_requests WHERE message LIKE '%AUDIT-CHATBOT-TEST%' OR name LIKE '%AUDIT-CHATBOT-TEST%'"
    ).fetchall()
    print("MATCHING_REQUESTS", [dict(r) for r in reqs])
    leads = conn.execute(
        "SELECT lead_id, source, preferred_date, preferred_time_window, conversation_id != '' as has_conv FROM revenue_leads WHERE problem_summary LIKE '%AUDIT-CHATBOT-TEST%' OR lead_id IN (SELECT public_id FROM service_requests WHERE message LIKE '%AUDIT-CHATBOT-TEST%')"
    ).fetchall()
    print("MATCHING_LEADS", [dict(r) for r in leads])
    appts = conn.execute("SELECT COUNT(*) n FROM revenue_appointments").fetchone()[0]
    print("APPOINTMENTS_TOTAL", appts)
    if leads:
        lead_ids = [r["lead_id"] for r in leads]
        q = ",".join("?" * len(lead_ids))
        linked = conn.execute(
            f"SELECT appointment_id, lead_id, date, start_time, status FROM revenue_appointments WHERE lead_id IN ({q})",
            lead_ids,
        ).fetchall()
        print("LINKED_APPOINTMENTS", [dict(r) for r in linked])
    conn.close()


def admin_api(values):
    password = values.get("ADMIN_PASSWORD", "")
    body = json.dumps({"password": password, "returnUrl": "/admin/citas"}).encode()
    req = urllib.request.Request(BASE + "/api/admin/login", data=body, method="POST")
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=20) as res:
            login = json.loads(res.read().decode())
            cookie = res.headers.get("Set-Cookie", "")
    except urllib.error.HTTPError as err:
        print("ADMIN_LOGIN_FAIL", err.code)
        return
    print("ADMIN_LOGIN_OK", login.get("ok"), "HAS_HS_ADMIN", "hs_admin=" in cookie)
    token = cookie.split(";")[0] if "hs_admin=" in cookie else ""
    req2 = urllib.request.Request(BASE + "/api/admin/appointments")
    if token:
        req2.add_header("Cookie", token)
    try:
        with urllib.request.urlopen(req2, timeout=20) as res:
            data = json.loads(res.read().decode())
        appts = data.get("appointments") or []
        print("API_APPOINTMENTS", len(appts), appts)
    except urllib.error.HTTPError as err:
        print("API_APPOINTMENTS_FAIL", err.code, err.read()[:200])


def main():
    import sys
    values = env_map()
    mode = sys.argv[1] if len(sys.argv) > 1 else "all"
    if mode == "persist":
        persistence_test()
        after_db()
        print("AUDIT_RUNTIME_DONE")
        return
    if mode == "dump":
        dump_env(values)
        dump_db()
        admin_api(values)
        print("AUDIT_RUNTIME_DONE")
        return
    if mode == "scenarios":
        scenarios()
        print("AUDIT_RUNTIME_DONE")
        return
    dump_env(values)
    dump_db()
    admin_api(values)
    scenarios()
    persistence_test()
    after_db()
    print("AUDIT_RUNTIME_DONE")


if __name__ == "__main__":
    main()
