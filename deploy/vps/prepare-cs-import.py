import json
from pathlib import Path
wf = json.loads(Path("/opt/apps/homestead/n8n/homestead-n8n-content-studio.json").read_text(encoding="utf-8"))
Path("/tmp/homestead-content-studio-import.json").write_text(json.dumps([wf]), encoding="utf-8")
Path("/tmp/del-cs.sql").write_text("DELETE FROM workflow_entity WHERE name LIKE 'HOMESTEAD%Content Studio';\n", encoding="utf-8")
print("prepared", wf.get("name"), "continueOnFail", next((n.get("continueOnFail") for n in wf["nodes"] if n.get("name")=="Homestead Content API"), None))
print("has503", any(n.get("name")=="Responder 503" for n in wf["nodes"]))
