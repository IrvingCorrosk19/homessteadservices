import json
import time
import urllib.error
import urllib.request
from pathlib import Path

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


def post(path, payload, headers):
    raw = json.dumps(payload).encode()
    req = urllib.request.Request(BASE + path, data=raw, method="POST")
    req.add_header("Content-Type", "application/json")
    for key, value in headers.items():
        req.add_header(key, value)
    try:
        with urllib.request.urlopen(req, timeout=20) as res:
            return res.status, json.loads(res.read().decode() or "{}")
    except urllib.error.HTTPError as err:
        body = err.read().decode() if err.fp else ""
        try:
            parsed = json.loads(body) if body else {}
        except Exception:
            parsed = {}
        return err.code, parsed


def main():
    secret = env_map().get("N8N_HOMESTEAD_WEBHOOK_SECRET") or ""
    now = str(int(time.time()))
    expired = str(int(time.time()) - 400)
    future = str(int(time.time()) + 400)
    payload = {"source": "wave-a-security"}
    cases = [
        ("missing secret", "/api/internal/content/scheduler-tick", payload, {"X-Homestead-Timestamp": now}, 401),
        ("wrong secret", "/api/internal/content/scheduler-tick", payload, {"X-Homestead-Timestamp": now, "X-Homestead-Webhook-Secret": "wrong"}, 401),
        ("expired timestamp", "/api/internal/content/scheduler-tick", payload, {"X-Homestead-Timestamp": expired, "X-Homestead-Webhook-Secret": secret}, 401),
        ("future timestamp", "/api/internal/content/scheduler-tick", payload, {"X-Homestead-Timestamp": future, "X-Homestead-Webhook-Secret": secret}, 401),
        (
            "forged telegram update",
            "/api/internal/content/telegram-update",
            {"body": {"update_id": 1}},
            {"X-Homestead-Timestamp": now, "X-Homestead-Webhook-Secret": "forged"},
            401,
        ),
    ]
    failed = 0
    for name, path, body, headers, expected in cases:
        status, data = post(path, body, headers)
        ok = status == expected
        if not ok:
            failed += 1
        print("SEC", name, status, "PASS" if ok else "FAIL")
    print("SECURITY", "PASS" if failed == 0 else "FAIL")


if __name__ == "__main__":
    main()
