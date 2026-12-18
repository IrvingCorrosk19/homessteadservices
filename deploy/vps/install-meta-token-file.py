#!/usr/bin/env python3
"""Install Page token from a 0600 file. Never prints the secret."""
from pathlib import Path
import re
import sys

src = Path(sys.argv[1])
env_path = Path("/opt/apps/homestead/deploy/vps/.env")
raw = src.read_text(encoding="utf-8", errors="replace")
token = re.sub(r"\s+", "", raw.strip().strip('"').strip("'"))
src.unlink(missing_ok=True)
if not token.startswith("EAA") or not re.fullmatch(r"[A-Za-z0-9_\-]+", token):
    print("TOKEN_REJECTED charset_or_prefix")
    raise SystemExit(1)
print("TOKEN_LENGTH", len(token))
lines = env_path.read_text(encoding="utf-8", errors="replace").splitlines()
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
if not any(x.startswith("CONTENT_DRY_RUN=") for x in out):
    out.append("CONTENT_DRY_RUN=true")
if not any(x.startswith("CONTENT_MODE=") for x in out):
    out.append("CONTENT_MODE=ASSISTED")
env_path.write_text("\n".join(out) + "\n", encoding="utf-8")
env_path.chmod(0o600)
print("TOKEN_WRITTEN SET")
print("CONTENT_DRY_RUN forced true")
print("CONTENT_MODE forced ASSISTED")
