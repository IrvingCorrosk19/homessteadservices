#!/usr/bin/env python3
"""Read-only Meta Graph inspection. Never prints tokens or .env contents."""
import json
import re
import subprocess
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

GRAPH = "https://graph.facebook.com/v22.0"
EXPECTED_APP = "1800317640994615"
EXPECTED_PAGE = "1390930010760052"
EXPECTED_PAGE_NAME = "Homestead Services"
EXPECTED_IG = "17841418928294546"

PUBLISH_SCOPES = (
    "pages_manage_posts",
    "pages_read_engagement",
    "pages_show_list",
    "instagram_basic",
    "instagram_content_publish",
)


def env_container(key: str) -> str:
    try:
        return subprocess.check_output(
            ["docker", "exec", "homestead_web", "printenv", key],
            text=True,
            stderr=subprocess.DEVNULL,
        ).strip()
    except subprocess.CalledProcessError:
        return ""


def redact(msg: str) -> str:
    text = str(msg or "")
    text = re.sub(r"access_token=[^&\s]+", "access_token=[REDACTED]", text, flags=re.I)
    text = re.sub(r"\bEAA[A-Za-z0-9]+", "[REDACTED_TOKEN]", text)
    return text[:180]


def graph_get(path: str, token: str, params: dict | None = None) -> tuple[int, dict]:
    query = dict(params or {})
    query["access_token"] = token
    url = f"{GRAPH}/{path.lstrip('/')}?{urllib.parse.urlencode(query)}"
    req = urllib.request.Request(url, method="GET", headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            return resp.status, json.loads(resp.read().decode() or "{}")
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode() if exc.fp else ""
        try:
            parsed = json.loads(raw) if raw else {}
        except json.JSONDecodeError:
            parsed = {"error": {"message": "http_error"}}
        err = parsed.get("error") or {}
        return exc.code, {"error": {"message": redact(err.get("message") or "http_error"), "code": err.get("code")}}


print("CONTENT_DRY_RUN", env_container("CONTENT_DRY_RUN") or "EMPTY")
print("CONTENT_MODE", env_container("CONTENT_MODE") or "EMPTY")
print("CONTENT_PUBLISH_ENABLED", env_container("CONTENT_PUBLISH_ENABLED") or "EMPTY")
print("META_GRAPH_VERSION", env_container("META_GRAPH_VERSION") or "EMPTY")
print("FACEBOOK_PAGE_ID", env_container("FACEBOOK_PAGE_ID") or "EMPTY")
print("INSTAGRAM_ACCOUNT_ID", env_container("INSTAGRAM_ACCOUNT_ID") or "EMPTY")
token = env_container("META_PAGE_ACCESS_TOKEN")
print("META_PAGE_ACCESS_TOKEN", "SET" if token else "EMPTY")
if not token:
    print("BLOCK", "token_empty")
    raise SystemExit(0)

st, me = graph_get("me", token, {"fields": "id,name"})
print("me_http", st)
if me.get("error"):
    print("me_error", me["error"].get("message"))
else:
    print("me_id_match", me.get("id") == EXPECTED_PAGE)
    print("me_name_match", me.get("name") == EXPECTED_PAGE_NAME)
    print("me_name", (me.get("name") or "")[:80])
    print("me_id", "EXPECTED" if me.get("id") == EXPECTED_PAGE else "MISMATCH")

st, page = graph_get(EXPECTED_PAGE, token, {"fields": "id,name,instagram_business_account"})
print("page_http", st)
if page.get("error"):
    print("page_error", page["error"].get("message"))
    ig_linked = ""
else:
    print("page_id_match", page.get("id") == EXPECTED_PAGE)
    print("page_name", (page.get("name") or "")[:80])
    ig_linked = ((page.get("instagram_business_account") or {}).get("id") or "")
    print("page_ig_linked", "EXPECTED" if ig_linked == EXPECTED_IG else ("SET_OTHER" if ig_linked else "EMPTY"))

st, ig = graph_get(EXPECTED_IG, token, {"fields": "id,username,name"})
print("ig_http", st)
if ig.get("error"):
    print("ig_error", ig["error"].get("message"))
else:
    print("ig_id_match", ig.get("id") == EXPECTED_IG)
    print("ig_username", (ig.get("username") or "")[:80])

st, dbg = graph_get("debug_token", token, {"input_token": token})
print("debug_http", st)
data = (dbg.get("data") or {}) if not dbg.get("error") else {}
if dbg.get("error"):
    print("debug_error", dbg["error"].get("message"))
    print("expiry", "unknown_debug_token_failed")
else:
    print("token_valid", data.get("is_valid"))
    print("token_type", data.get("type") or "")
    print("app_id_match", str(data.get("app_id") or "") == EXPECTED_APP)
    print("application", (data.get("application") or "")[:80])
    scopes = data.get("scopes") or []
    print("granted_scopes", ",".join(sorted(str(s) for s in scopes)))
    missing = [s for s in PUBLISH_SCOPES if s not in scopes]
    print("publish_scopes_missing", ",".join(missing) if missing else "none")
    print("note_scopes", "These are granted on the token, not app-review selected permissions.")
    expires_at = data.get("expires_at")
    data_access = data.get("data_access_expires_at")
    print("expires_at_raw", expires_at)
    if expires_at in (None, ""):
        print("expiry", "unknown_field_absent")
    elif int(expires_at) == 0:
        print("expiry", "graph_zero_not_certified_permanent")
    else:
        print(
            "expiry",
            datetime.fromtimestamp(int(expires_at), tz=timezone.utc).isoformat(),
        )
    print("data_access_expires_at_raw", data_access)
    if data_access in (None, "", 0):
        print("data_access_expiry", "unknown_or_zero")
    else:
        print(
            "data_access_expiry",
            datetime.fromtimestamp(int(data_access), tz=timezone.utc).isoformat(),
        )

print("VERIFY_READONLY_DONE")
