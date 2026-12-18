#!/usr/bin/env python3
import sqlite3
import subprocess
import time

print("ready", subprocess.check_output(["curl","-sS","-o","/dev/null","-w","%{http_code}","http://127.0.0.1:3091/api/ready"], text=True).strip())
time.sleep(1)
# Force migrate by hitting health isn't enough; call scheduler-tick without secret should 401 but still...
print("media_no_sig", subprocess.check_output(["curl","-sS","-o","/dev/null","-w","%{http_code}","https://homestead.lat/api/content/media"], text=True).strip())
con = sqlite3.connect("/opt/apps/homestead/data/homestead.sqlite")
cols = [r[1] for r in con.execute("PRAGMA table_info(content_jobs)")]
print("job_cols_has_live_once", "live_once" in cols)
print("job_cols_has_approved_version", "approved_version" in cols)
pub = [r[1] for r in con.execute("PRAGMA table_info(content_publications)")]
print("pub_has_permalink", "permalink" in pub)
print("pub_has_container", "container_id" in pub)
print("requests", con.execute("SELECT COUNT(*) FROM service_requests").fetchone()[0])
print("appointments", con.execute("SELECT COUNT(*) FROM revenue_appointments").fetchone()[0])
con.close()
print("env CONTENT_DRY_RUN", subprocess.check_output(["docker","exec","homestead_web","printenv","CONTENT_DRY_RUN"], text=True).strip())
print("env CONTENT_MODE", subprocess.check_output(["docker","exec","homestead_web","printenv","CONTENT_MODE"], text=True).strip())
print("env CONTENT_PUBLISH_ENABLED", subprocess.check_output(["docker","exec","homestead_web","printenv","CONTENT_PUBLISH_ENABLED"], text=True).strip())
for k in ("META_PAGE_ACCESS_TOKEN","FACEBOOK_PAGE_ID","INSTAGRAM_ACCOUNT_ID"):
    try:
        v = subprocess.check_output(["docker","exec","homestead_web","printenv",k], text=True, stderr=subprocess.DEVNULL).strip()
        print(f"{k}={'SET' if v else 'EMPTY'}")
    except subprocess.CalledProcessError:
        print(f"{k}=EMPTY")
