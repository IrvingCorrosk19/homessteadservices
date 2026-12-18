#!/bin/sh
# Hidden Page token installer. Never echoes the token. Refuses to replace a SET token
# unless --replace is passed AFTER a read-only status check.
set -eu
ENV=/opt/apps/homestead/deploy/vps/.env
COMPOSE=/opt/apps/homestead/deploy/vps
REPLACE=0
if [ "${1:-}" = "--replace" ]; then
  REPLACE=1
fi

python3 - <<'PY'
from pathlib import Path
path = Path("/opt/apps/homestead/deploy/vps/.env")
token = ""
dry = ""
for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
    if line.startswith("META_PAGE_ACCESS_TOKEN="):
        token = line.split("=", 1)[1].strip().strip('"').strip("'")
    if line.startswith("CONTENT_DRY_RUN="):
        dry = line.split("=", 1)[1].strip().strip('"').strip("'")
print("TOKEN", "SET" if token else "EMPTY")
print("CONTENT_DRY_RUN", dry or "MISSING")
open("/tmp/hs-meta-token-state", "w", encoding="utf-8").write("SET" if token else "EMPTY")
PY

STATE=$(cat /tmp/hs-meta-token-state)
rm -f /tmp/hs-meta-token-state
if [ "$STATE" = "SET" ] && [ "$REPLACE" -ne 1 ]; then
  echo "REFUSE_REPLACE: META_PAGE_ACCESS_TOKEN already SET."
  echo "Run a read-only check first. Only then: sh $0 --replace"
  exit 2
fi

if [ "$REPLACE" -eq 1 ] && [ "$STATE" != "SET" ]; then
  echo "No existing token to replace; continuing as first install."
fi

printf "Pega el token de Página (no se muestra) y pulsa Enter: "
stty -echo
IFS= read -r TOKEN
stty echo
printf "\n"
if [ -z "$TOKEN" ]; then
  echo "EMPTY_INPUT"
  exit 1
fi

umask 077
TMP=$(mktemp)
printf '%s' "$TOKEN" > "$TMP"
unset TOKEN
python3 - "$TMP" <<'PY'
from pathlib import Path
import sys
token_file = Path(sys.argv[1])
token = token_file.read_text(encoding="utf-8")
token_file.unlink(missing_ok=True)
path = Path("/opt/apps/homestead/deploy/vps/.env")
lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
found = False
out = []
for line in lines:
    if line.startswith("META_PAGE_ACCESS_TOKEN="):
        out.append("META_PAGE_ACCESS_TOKEN=" + token)
        found = True
    elif line.startswith("CONTENT_DRY_RUN="):
        out.append("CONTENT_DRY_RUN=true")
    else:
        out.append(line)
if not found:
    out.append("META_PAGE_ACCESS_TOKEN=" + token)
if not any(line.startswith("CONTENT_DRY_RUN=") for line in out):
    out.append("CONTENT_DRY_RUN=true")
path.write_text("\n".join(out) + "\n", encoding="utf-8")
path.chmod(0o600)
print("TOKEN_WRITTEN SET")
print("CONTENT_DRY_RUN forced true")
PY
rm -f "$TMP"

cd "$COMPOSE"
docker compose --project-name homestead up -d --no-build --force-recreate homestead_web
i=0
while [ "$i" -lt 24 ]; do
  i=$((i + 1))
  st=$(docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' homestead_web 2>/dev/null || echo unknown)
  echo "t=${i} status=${st}"
  echo "$st" | grep -q 'running healthy' && break
  sleep 3
done
echo "CONTENT_DRY_RUN=$(docker exec homestead_web printenv CONTENT_DRY_RUN)"
echo "CONTENT_MODE=$(docker exec homestead_web printenv CONTENT_MODE)"
echo "FACEBOOK_PAGE_ID=$(docker exec homestead_web printenv FACEBOOK_PAGE_ID)"
echo "INSTAGRAM_ACCOUNT_ID=$(docker exec homestead_web printenv INSTAGRAM_ACCOUNT_ID)"
if docker exec homestead_web printenv META_PAGE_ACCESS_TOKEN >/dev/null 2>&1; then
  tok=$(docker exec homestead_web printenv META_PAGE_ACCESS_TOKEN || true)
  if [ -n "$tok" ]; then echo "META_PAGE_ACCESS_TOKEN=SET"; else echo "META_PAGE_ACCESS_TOKEN=EMPTY"; fi
fi
curl -sS -o /dev/null -w "loopback:%{http_code}\n" http://127.0.0.1:3091/api/health
echo TOKEN_APPLY_OK
