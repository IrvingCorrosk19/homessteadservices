#!/usr/bin/env python3
"""Post-cleanup smoke: admin login + admin pages + canary HS create/remove."""
from __future__ import annotations

import http.cookiejar
import json
import os
import sqlite3
import sys
import urllib.error
import urllib.request

BASE = os.environ.get("HOMESTEAD_BASE", "https://homestead.lat")
DB = os.environ.get("HOMESTEAD_DB", "/opt/apps/homestead/data/homestead.sqlite")
ENV = os.environ.get("HOMESTEAD_ENV", "/opt/apps/homestead/deploy/vps/.env")


def load_admin_password() -> str | None:
    if not os.path.isfile(ENV):
        return None
    for line in open(ENV, encoding="utf-8"):
        if line.startswith("ADMIN_PASSWORD="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    return None


def http_get(path: str, opener) -> tuple[int, str]:
    req = urllib.request.Request(BASE + path, method="GET")
    try:
        with opener.open(req, timeout=25) as resp:
            return resp.status, resp.geturl()
    except urllib.error.HTTPError as e:
        return e.code, e.geturl() if e.fp else path


def main() -> int:
    results: dict[str, object] = {"base": BASE}
    cj = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))

    for path in ["/admin/login", "/admin/solicitudes", "/admin/citas", "/admin/clientes"]:
        code, url = http_get(path, opener)
        results[f"GET {path}"] = {"status": code, "final_url": url}

    pw = load_admin_password()
    if not pw:
        results["login"] = "SKIP_NO_PASSWORD"
        print(json.dumps(results, indent=2))
        return 1

    login_req = urllib.request.Request(
        BASE + "/api/admin/login",
        data=json.dumps({"password": pw}).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with opener.open(login_req, timeout=25) as resp:
            results["login"] = {"status": resp.status, "ok": resp.status == 200}
    except urllib.error.HTTPError as e:
        results["login"] = {"status": e.code, "ok": False}
        print(json.dumps(results, indent=2))
        return 1

    for path in ["/admin/solicitudes", "/admin/citas", "/admin/clientes", "/admin/retencion"]:
        code, url = http_get(path, opener)
        results[f"AUTH {path}"] = {"status": code, "final_url": url}

    # Canary via contact API (multipart/form-urlencoded)
    from urllib.parse import urlencode

    canary_form = urlencode(
        {
            "name": "TEST-CLEANUP-CANARY",
            "phone": "6000-0001",
            "email": "canary-cleanup@homestead.test",
            "property": "apartment",
            "service": "ac",
            "message": "Canary post-cleanup validation — safe to delete",
        }
    ).encode()
    contact_req = urllib.request.Request(
        BASE + "/api/contact",
        data=canary_form,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )
    try:
        with opener.open(contact_req, timeout=30) as resp:
            body = json.loads(resp.read().decode())
            results["canary_create"] = {"status": resp.status, "body": body}
    except urllib.error.HTTPError as e:
        results["canary_create"] = {"status": e.code, "error": e.read().decode()[:200]}
        print(json.dumps(results, indent=2))
        return 1

    public_id = None
    if isinstance(results.get("canary_create"), dict):
        body = results["canary_create"].get("body")
        if isinstance(body, dict):
            public_id = body.get("requestId") or body.get("publicId") or body.get("id")

    con = sqlite3.connect(DB)
    hs_count = con.execute("SELECT COUNT(*) FROM service_requests").fetchone()[0]
    outbox_count = con.execute("SELECT COUNT(*) FROM automation_outbox").fetchone()[0]
    results["canary_db"] = {"service_requests": hs_count, "outbox": outbox_count, "public_id": public_id}

    if public_id:
        con.execute("DELETE FROM automation_outbox WHERE correlation_id = ?", (public_id,))
        con.execute("DELETE FROM service_request_messages WHERE public_id = ?", (public_id,))
        con.execute("DELETE FROM service_requests WHERE public_id = ?", (public_id,))
        con.commit()
        results["canary_removed"] = True
        results["canary_db_after"] = {
            "service_requests": con.execute("SELECT COUNT(*) FROM service_requests").fetchone()[0],
            "outbox": con.execute("SELECT COUNT(*) FROM automation_outbox").fetchone()[0],
        }
    else:
        results["canary_removed"] = False
    con.close()

    print(json.dumps(results, indent=2))
    login_ok = isinstance(results.get("login"), dict) and results["login"].get("ok")
    pages_ok = all(
        isinstance(results.get(f"AUTH {p}"), dict) and results[f"AUTH {p}"]["status"] == 200
        for p in ["/admin/solicitudes", "/admin/citas", "/admin/clientes"]
    )
    canary_ok = hs_count >= 1 and results.get("canary_removed") is True
    return 0 if login_ok and pages_ok and canary_ok else 1


if __name__ == "__main__":
    sys.exit(main())
