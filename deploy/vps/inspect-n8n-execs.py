#!/usr/bin/env python3
import subprocess
print(
    subprocess.check_output(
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
            "-F",
            "|",
            "-c",
            'SELECT w.name, e.status, e."startedAt" FROM execution_entity e JOIN workflow_entity w ON w.id=e."workflowId" WHERE w.id IN (\'nGiCm9Yt3PzPzDP9\',\'ZiQfUIPtEq3RsqVW\',\'aSGBqm6D5SjSsYGL\') ORDER BY e."startedAt" DESC LIMIT 12;',
        ],
        text=True,
    )
)
