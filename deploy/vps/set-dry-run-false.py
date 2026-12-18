#!/usr/bin/env python3
from pathlib import Path
p = Path("/opt/apps/homestead/deploy/vps/.env")
text = p.read_text(encoding="utf-8")
lines = []
found = False
for line in text.splitlines():
    if line.startswith("AI_CONCIERGE_DRY_RUN="):
        lines.append("AI_CONCIERGE_DRY_RUN=false")
        found = True
    else:
        lines.append(line)
if not found:
    lines.append("AI_CONCIERGE_DRY_RUN=false")
p.write_text("\n".join(lines) + "\n", encoding="utf-8")
print("AI_CONCIERGE_DRY_RUN=false")
