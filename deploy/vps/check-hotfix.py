#!/usr/bin/env python3
from pathlib import Path
p = Path("/opt/apps/homestead/src/lib/concierge-engine.ts")
text = p.read_text(encoding="utf-8")
print("HAS_BOOKED_CONFIRM_FIX", "Ya está en nuestro calendario" in text)
print("HAS_GREET_RULE", "Nunca te quedes" in Path("/opt/apps/homestead/src/lib/concierge-knowledge.ts").read_text(encoding="utf-8"))
