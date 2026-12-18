#!/usr/bin/env python3
"""Inspect token hygiene without printing the secret. Optionally strip CR/quotes/whitespace."""
from pathlib import Path
import os
import re
import subprocess
import sys

ENV = Path("/opt/apps/homestead/deploy/vps/.env")
APPLY = "--apply" in sys.argv


def parse_token_line(text: str) -> str:
    for line in text.splitlines():
        if line.startswith("META_PAGE_ACCESS_TOKEN="):
            return line.split("=", 1)[1]
    return ""


raw = parse_token_line(ENV.read_text(encoding="utf-8", errors="replace"))
cleaned = raw.strip().strip('"').strip("'").replace("\r", "").replace("\n", "").strip()
cleaned = re.sub(r"\s+", "", cleaned)

print("file_empty", not bool(raw))
print("file_length", len(raw))
print("cleaned_length", len(cleaned))
print("has_cr", "\r" in raw)
print("has_lf", "\n" in raw)
print("has_quotes", raw[:1] in {'"', "'"} or raw.endswith('"') or raw.endswith("'"))
print("has_whitespace", bool(re.search(r"\s", raw)))
print("starts_eaa", cleaned.upper().startswith("EAA"))
print("charset_ok", bool(re.fullmatch(r"[A-Za-z0-9_\-]+", cleaned)) if cleaned else False)

try:
    proc = subprocess.check_output(
        ["docker", "exec", "homestead_web", "printenv", "META_PAGE_ACCESS_TOKEN"],
        text=True,
        stderr=subprocess.DEVNULL,
    )
    container = proc[:-1] if proc.endswith("\n") else proc
except subprocess.CalledProcessError:
    container = ""
print("container_empty", not bool(container))
print("container_length", len(container))
print("container_has_cr", "\r" in container)
print("container_matches_file_clean", container == cleaned)

if APPLY and cleaned and cleaned != raw:
    lines = ENV.read_text(encoding="utf-8", errors="replace").splitlines()
    out = []
    found = False
    for line in lines:
        if line.startswith("META_PAGE_ACCESS_TOKEN="):
            out.append("META_PAGE_ACCESS_TOKEN=" + cleaned)
            found = True
        else:
            out.append(line)
    if not found:
        out.append("META_PAGE_ACCESS_TOKEN=" + cleaned)
    ENV.write_text("\n".join(out) + "\n", encoding="utf-8")
    ENV.chmod(0o600)
    print("SANITIZED", "yes")
elif APPLY:
    print("SANITIZED", "no_change")
else:
    print("SANITIZED", "dry")
