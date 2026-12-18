#!/usr/bin/env python3
import json
import subprocess
import sys

exec_id = sys.argv[1]
start = int(sys.argv[2]) if len(sys.argv) > 2 else 180
end = int(sys.argv[3]) if len(sys.argv) > 3 else 220
raw = subprocess.check_output(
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
        f'SELECT data FROM execution_data WHERE "executionId"={exec_id};',
    ],
    text=True,
)
doc = json.loads(raw)
for i in range(start, min(end, len(doc))):
    v = doc[i]
    print(i, json.dumps(v, ensure_ascii=False)[:300])
