#!/usr/bin/env python3
"""Move the recovered slot that fell outside 18:00-20:00 Panama. Does not publish."""
import sqlite3
from datetime import datetime, timezone, timedelta

con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
row = con.execute(
    "SELECT public_id, recommended_publish_at FROM content_jobs WHERE public_id='HC-2026-000033'"
).fetchone()
print("before", row)
# Next valid after HC-2026-000032 (2026-10-12 18:01 Panama) + 36h cadence -> 2026-10-14 18:00 Panama
at = "2026-10-14T23:00:00.000Z"
reason = "miércoles, 14 de octubre, 6:00 p. m. — próximo espacio y evita publicar el lote a la vez."
now = datetime.now(timezone.utc).isoformat()
con.execute(
    """
    UPDATE content_jobs
    SET recommended_publish_at = ?, recommendation_reason = ?, updated_at = ?
    WHERE public_id = 'HC-2026-000033' AND status = 'AWAITING_APPROVAL'
    """,
    (at, reason, now),
)
con.commit()
print("after", con.execute("SELECT public_id, recommended_publish_at, status FROM content_jobs WHERE public_id='HC-2026-000033'").fetchone())
print("SLOT_FIXED")
