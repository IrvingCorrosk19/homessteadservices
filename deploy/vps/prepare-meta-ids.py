#!/usr/bin/env python3
"""Upsert Meta IDs and dry-run. Never prints values. Never writes META_PAGE_ACCESS_TOKEN."""
from datetime import datetime, timezone
from pathlib import Path
import sqlite3
import subprocess

ENV = Path("/opt/apps/homestead/deploy/vps/.env")
WANTED = {
    "CONTENT_DRY_RUN": "true",
    "CONTENT_MODE": "ASSISTED",
    "META_GRAPH_VERSION": "v22.0",
    "FACEBOOK_PAGE_ID": "1390930010760052",
    "INSTAGRAM_ACCOUNT_ID": "17841418928294546",
    "META_APP_ID": "1800317640994615",
}
PROTECTED = {"META_PAGE_ACCESS_TOKEN"}


def parse_env(text: str) -> list[tuple[str, str, str]]:
    rows = []
    for line in text.splitlines():
        if not line or line.lstrip().startswith("#") or "=" not in line:
            rows.append(("", "", line))
            continue
        key, _, val = line.partition("=")
        rows.append((key.strip(), val, line))
    return rows


def status(val: str) -> str:
    raw = val.strip().strip('"').strip("'")
    return "SET" if raw else "EMPTY"


text = ENV.read_text(encoding="utf-8", errors="replace")
rows = parse_env(text)
current = {key: val for key, val, _ in rows if key}

print("=== before (SET/EMPTY only) ===")
for key in [
    "CONTENT_DRY_RUN",
    "CONTENT_MODE",
    "CONTENT_PUBLISH_ENABLED",
    "META_GRAPH_VERSION",
    "FACEBOOK_PAGE_ID",
    "META_PAGE_ID",
    "INSTAGRAM_ACCOUNT_ID",
    "META_APP_ID",
    "META_PAGE_ACCESS_TOKEN",
]:
    print(key, status(current.get(key, "")))

legacy = current.get("META_PAGE_ID", "").strip().strip('"').strip("'")
facebook = WANTED["FACEBOOK_PAGE_ID"]
if legacy and legacy != facebook:
    print("META_PAGE_ID_CONFLICT", "SET_DIFFERENT")
    print("ACTION", "FACEBOOK_PAGE_ID will be canonical; META_PAGE_ID left unchanged")
else:
    print("META_PAGE_ID_CONFLICT", "no")

stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
backup_dir = Path(f"/opt/backups/homestead-pre-meta-connect-{stamp}")
backup_dir.mkdir(parents=True, exist_ok=True)
(backup_dir / "env.preserve").write_bytes(ENV.read_bytes())
(backup_dir / "env.preserve").chmod(0o600)
src = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
dst = sqlite3.connect(str(backup_dir / "homestead.sqlite"))
src.backup(dst)
src.close()
check = sqlite3.connect(str(backup_dir / "homestead.sqlite"))
print("BACKUP_DIR", backup_dir)
print("SQLITE_INTEGRITY", check.execute("PRAGMA integrity_check").fetchone()[0])
print("REQUESTS", check.execute("SELECT COUNT(*) FROM service_requests").fetchone()[0])
print("APPOINTMENTS", check.execute("SELECT COUNT(*) FROM revenue_appointments").fetchone()[0])
print("CAMPAIGNS", check.execute("SELECT COUNT(*) FROM campaigns").fetchone()[0])
print("CONTENT_JOBS", check.execute("SELECT COUNT(*) FROM content_jobs").fetchone()[0])
check.close()

changed = []
keys_present = {key for key, _, _ in rows if key}
new_lines = []
for key, val, raw in rows:
    if not key:
        new_lines.append(raw)
        continue
    if key in PROTECTED:
        new_lines.append(raw)
        continue
    if key in WANTED and val.strip().strip('"').strip("'") != WANTED[key]:
        new_lines.append(f"{key}={WANTED[key]}")
        changed.append(key)
    else:
        new_lines.append(raw)
for key, value in WANTED.items():
    if key not in keys_present:
        new_lines.append(f"{key}={value}")
        changed.append(key)
ENV.write_text("\n".join(new_lines) + "\n", encoding="utf-8")
ENV.chmod(0o600)

after = {k: v for k, v, _ in parse_env(ENV.read_text(encoding="utf-8", errors="replace")) if k}
print("=== after (SET/EMPTY only) ===")
for key in list(WANTED) + ["META_PAGE_ACCESS_TOKEN", "META_PAGE_ID"]:
    print(key, status(after.get(key, "")))
print("CHANGED_KEYS", ",".join(changed) if changed else "none")
print("TOKEN_TOUCHED", "no")
print("PREPARE_OK")
