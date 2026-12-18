#!/usr/bin/env python3
"""Exchange a User token for a long-lived Page token. Never prints secrets."""
from datetime import datetime, timezone
from pathlib import Path
import getpass
import json
import re
import ssl
import sys
import urllib.error
import urllib.parse
import urllib.request

GRAPH = "https://graph.facebook.com/v22.0"
EXPECTED_APP = "1800317640994615"
EXPECTED_PAGE = "1390930010760052"
ENV = Path("/opt/apps/homestead/deploy/vps/.env")
CTX = ssl.create_default_context()


def redact(msg: str) -> str:
    text = str(msg or "")
    text = re.sub(r"access_token=[^&\s]+", "access_token=[REDACTED]", text, flags=re.I)
    text = re.sub(r"\bEAA[A-Za-z0-9]+", "[REDACTED_TOKEN]", text)
    return text[:180]


def read_hidden(prompt: str) -> str:
    value = getpass.getpass(prompt)
    return re.sub(r"\s+", "", value.strip().strip('"').strip("'"))


def graph(path: str, token: str | None = None, extra: dict | None = None, method="GET"):
    query = dict(extra or {})
    if token:
        query["access_token"] = token
    url = f"{GRAPH}/{path.lstrip('/')}?{urllib.parse.urlencode(query)}"
    req = urllib.request.Request(url, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30, context=CTX) as resp:
            return resp.status, json.loads(resp.read().decode() or "{}")
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode() if exc.fp else ""
        try:
            parsed = json.loads(raw) if raw else {}
        except json.JSONDecodeError:
            parsed = {"error": {"message": "http_error"}}
        err = parsed.get("error") or {}
        return exc.code, {"error": {"message": redact(err.get("message") or "http_error"), "code": err.get("code")}}


def env_app_id() -> str:
    for line in ENV.read_text(encoding="utf-8", errors="replace").splitlines():
        if line.startswith("META_APP_ID="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    return EXPECTED_APP


def write_page_token(token: str) -> None:
    lines = ENV.read_text(encoding="utf-8", errors="replace").splitlines()
    out = []
    found = False
    for line in lines:
        if line.startswith("META_PAGE_ACCESS_TOKEN="):
            out.append("META_PAGE_ACCESS_TOKEN=" + token)
            found = True
        elif line.startswith("CONTENT_DRY_RUN="):
            out.append("CONTENT_DRY_RUN=true")
        elif line.startswith("CONTENT_MODE="):
            out.append("CONTENT_MODE=ASSISTED")
        else:
            out.append(line)
    if not found:
        out.append("META_PAGE_ACCESS_TOKEN=" + token)
    ENV.write_text("\n".join(out) + "\n", encoding="utf-8")
    ENV.chmod(0o600)


app_id = env_app_id()
print("APP_ID", app_id)
print("EXPECTED_PAGE", EXPECTED_PAGE)
print("GRAPH", GRAPH)
print("Need 1) App Secret  2) short-lived USER token (not Page)")
print("Paste is hidden. Press Enter after each value.")
app_secret = read_hidden("App Secret (oculto): ")
user_token = read_hidden("Token de USUARIO (oculto): ")
if not app_secret or not user_token:
    print("EMPTY_INPUT")
    raise SystemExit(1)

st, dbg = graph("debug_token", user_token, {"input_token": user_token})
data = dbg.get("data") or {}
print("user_debug_http", st)
if dbg.get("error"):
    print("BLOCK", redact(dbg["error"].get("message") or "debug_failed"))
    raise SystemExit(2)
print("input_type", data.get("type") or "")
print("input_valid", data.get("is_valid"))
print("input_app_match", str(data.get("app_id") or "") == EXPECTED_APP)
if data.get("type") != "USER":
    print("BLOCK need_user_token_not_page")
    raise SystemExit(3)
if not data.get("is_valid"):
    print("BLOCK user_token_invalid")
    raise SystemExit(3)
if str(data.get("app_id") or "") != EXPECTED_APP:
    print("BLOCK wrong_app")
    raise SystemExit(3)

st, exchanged = graph(
    "oauth/access_token",
    extra={
        "grant_type": "fb_exchange_token",
        "client_id": app_id,
        "client_secret": app_secret,
        "fb_exchange_token": user_token,
    },
)
print("exchange_http", st)
app_secret = ""
user_token = ""
if exchanged.get("error"):
    print("BLOCK", redact(exchanged["error"].get("message") or "exchange_failed"))
    raise SystemExit(4)
long_user = exchanged.get("access_token") or ""
expires_in = exchanged.get("expires_in")
print("long_user_token", "SET" if long_user else "EMPTY")
print("long_user_expires_in_seconds", expires_in if expires_in is not None else "absent")
if expires_in:
    print("long_user_expires_in_days", round(int(expires_in) / 86400, 1))

st, me = graph("me", long_user, {"fields": "id"})
print("me_http", st)
if me.get("error") or not me.get("id"):
    print("BLOCK", redact((me.get("error") or {}).get("message") or "me_failed"))
    raise SystemExit(5)
user_id = str(me["id"])
print("user_id", "SET")

st, accounts = graph(f"{user_id}/accounts", long_user, {"fields": "id,name,access_token,instagram_business_account"})
print("accounts_http", st)
long_user = ""
if accounts.get("error"):
    print("BLOCK", redact(accounts["error"].get("message") or "accounts_failed"))
    raise SystemExit(6)
pages = accounts.get("data") or []
print("pages_returned", len(pages))
match = next((row for row in pages if str(row.get("id")) == EXPECTED_PAGE), None)
if not match or not match.get("access_token"):
    print("BLOCK homestead_page_not_in_accounts")
    raise SystemExit(7)
page_token = match["access_token"]
print("page_name", (match.get("name") or "")[:80])
print("page_id_match", True)

st, page_dbg = graph("debug_token", page_token, {"input_token": page_token})
pdata = page_dbg.get("data") or {}
print("page_debug_http", st)
if page_dbg.get("error"):
    print("BLOCK", redact(page_dbg["error"].get("message") or "page_debug_failed"))
    raise SystemExit(8)
print("page_token_valid", pdata.get("is_valid"))
print("page_token_type", pdata.get("type") or "")
print("page_app_match", str(pdata.get("app_id") or "") == EXPECTED_APP)
print("page_application", (pdata.get("application") or "")[:80])
scopes = pdata.get("scopes") or []
print("granted_scopes", ",".join(sorted(str(s) for s in scopes)))
expires_at = pdata.get("expires_at")
print("expires_at_raw", expires_at)
if expires_at in (None, ""):
    print("expiry", "unknown_field_absent")
elif int(expires_at) == 0:
    print("expiry", "graph_zero_not_certified_permanent")
else:
    print("expiry", datetime.fromtimestamp(int(expires_at), tz=timezone.utc).isoformat())
data_access = pdata.get("data_access_expires_at")
print("data_access_expires_at_raw", data_access)
if data_access in (None, "", 0):
    print("data_access_expiry", "unknown_or_zero")
else:
    print("data_access_expiry", datetime.fromtimestamp(int(data_access), tz=timezone.utc).isoformat())

if pdata.get("type") != "PAGE" or not pdata.get("is_valid"):
    print("BLOCK page_token_not_valid_page")
    raise SystemExit(8)

write_page_token(page_token)
page_token = ""
print("PAGE_TOKEN_INSTALLED SET")
print("CONTENT_DRY_RUN forced true")
print("EXCHANGE_OK")
