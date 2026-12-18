from pathlib import Path
Path("/tmp/list-hs.sql").write_text(
    'SELECT id, name, active FROM workflow_entity WHERE name LIKE \'HOMESTEAD%\';\n'
    'SELECT "webhookPath", method FROM webhook_entity;\n'
    'SELECT name, active FROM workflow_entity WHERE name LIKE \'%9TG%\';\n',
    encoding="utf-8",
)
print("sql_ready")
