#!/usr/bin/env python3
from pathlib import Path
import subprocess

def status(val: str) -> str:
    return "SET" if val.strip().strip('"').strip("'") else "EMPTY"

env = Path("/opt/apps/homestead/deploy/vps/.env").read_text(encoding="utf-8", errors="replace")
keys = {}
for line in env.splitlines():
    if not line or line.lstrip().startswith("#") or "=" not in line:
        continue
    k, _, v = line.partition("=")
    keys[k.strip()] = v

for key in ["META_APP_ID", "META_APP_SECRET", "META_PAGE_ACCESS_TOKEN", "CONTENT_DRY_RUN", "CONTENT_MODE"]:
    print(key, status(keys.get(key, "")))

def cenv(key):
    try:
        return subprocess.check_output(["docker", "exec", "homestead_web", "printenv", key], text=True, stderr=subprocess.DEVNULL).strip()
    except subprocess.CalledProcessError:
        return ""

print("container_DRY_RUN", cenv("CONTENT_DRY_RUN") or "EMPTY")
print("container_MODE", cenv("CONTENT_MODE") or "EMPTY")
print("container_TOKEN", "SET" if cenv("META_PAGE_ACCESS_TOKEN") else "EMPTY")
