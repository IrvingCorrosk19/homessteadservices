#!/usr/bin/env python3
from pathlib import Path
import sys

path = Path("/opt/apps/homestead/deploy/vps/.env")
key = sys.argv[1]
val = sys.argv[2]
lines = path.read_text().splitlines()
found = False
out = []
for line in lines:
    if line.startswith(key + "="):
        out.append(f"{key}={val}")
        found = True
    else:
        out.append(line)
if not found:
    out.append(f"{key}={val}")
path.write_text("\n".join(out) + "\n")
print(f"SET {key}")
