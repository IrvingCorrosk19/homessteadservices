#!/usr/bin/env python3
"""Put HC-2026-000033 back on a valid Panama window after batch approve. No publish."""
import sqlite3
from datetime import datetime, timezone

con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
row = con.execute(
    "SELECT public_id, status, recommended_publish_at FROM content_jobs WHERE public_id='HC-2026-000033'"
).fetchone()
print("before", row)
if not row or row[1] != "SCHEDULED":
    raise SystemExit("unexpected_status")
at = "2026-10-14T23:00:00.000Z"
reason = "miércoles, 14 de octubre, 6:00 p. m. — horario en ventana de Panamá (lote no simultáneo)."
now = datetime.now(timezone.utc).isoformat()
con.execute(
    """
    UPDATE content_jobs
    SET recommended_publish_at = ?, recommendation_reason = ?, updated_at = ?
    WHERE public_id = 'HC-2026-000033' AND status = 'SCHEDULED'
    """,
    (at, reason, now),
)
con.commit()
print("after", con.execute(
    "SELECT public_id, status, approved_version, recommended_publish_at FROM content_jobs WHERE public_id='HC-2026-000033'"
).fetchone())
print("SLOT_FIXED")
