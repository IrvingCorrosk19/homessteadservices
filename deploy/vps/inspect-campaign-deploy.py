#!/usr/bin/env python3
import subprocess

def sh(cmd):
    return subprocess.check_output(cmd, text=True, stderr=subprocess.STDOUT).strip()

print("container", sh(["docker", "inspect", "-f", "{{.Id}} {{.State.Health.Status}} {{.Created}}", "homestead_web"]))
print("image", sh(["docker", "inspect", "-f", "{{.Image}}", "homestead_web"]))
for key in [
    "CONTENT_DRY_RUN",
    "CONTENT_MODE",
    "CONTENT_PUBLISH_ENABLED",
    "CONTENT_TIMEZONE",
]:
    print(key, sh(["docker", "exec", "homestead_web", "printenv", key]))
print(
    "campaign_ops_disk",
    subprocess.call(["test", "-f", "/opt/apps/homestead/src/app/api/internal/content/campaign-ops/route.ts"]) == 0,
)
print(
    "pause_in_publisher",
    "campaignJobPaused" in open("/opt/apps/homestead/src/lib/content-publish.ts", encoding="utf-8").read(),
)
wf = sh(
    [
        "docker",
        "exec",
        "n8n_postgres",
        "psql",
        "-U",
        "n8nuser",
        "-d",
        "n8n",
        "-At",
        "-c",
        "SELECT id, name, active FROM workflow_entity WHERE name ILIKE '%HOMESTEAD%' ORDER BY name;",
    ]
)
print("WORKFLOWS")
print(wf)
nodes = sh(
    [
        "docker",
        "exec",
        "n8n_postgres",
        "psql",
        "-U",
        "n8nuser",
        "-d",
        "n8n",
        "-At",
        "-c",
        "SELECT nodes::text FROM workflow_entity WHERE id='nGiCm9Yt3PzPzDP9';",
    ]
)
print("scheduler_norm", "Normalizar respuesta" in nodes)
print("scheduler_alert", "Avisar fallo Homestead" in nodes)
