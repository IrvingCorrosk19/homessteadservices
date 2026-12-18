#!/usr/bin/env python3
import json, subprocess, sys

sql = """
SELECT id, updated_at, state_json
FROM conversations
ORDER BY updated_at DESC
LIMIT 1;
"""
raw = subprocess.check_output(
    [
        "docker",
        "exec",
        "homestead_web",
        "node",
        "-e",
        """
const Database=require('better-sqlite3');
const db=new Database('/app/data/homestead.sqlite',{readonly:true});
const r=db.prepare('SELECT id, updated_at, state_json FROM conversations ORDER BY updated_at DESC LIMIT 1').get();
console.log(JSON.stringify(r));
""",
    ],
    text=True,
)
row = json.loads(raw.strip())
st = json.loads(row["state_json"])
print("id", row["id"], "updated", row["updated_at"])
print(
    json.dumps(
        {
            "problem": st.get("problem"),
            "primaryService": st.get("primaryService") or st.get("service"),
            "phone": st.get("phone"),
            "contactStatus": st.get("contactStatus"),
            "location": st.get("location"),
            "activeLeadId": st.get("activeLeadId"),
            "name": st.get("name"),
            "facts": st.get("facts"),
        },
        ensure_ascii=False,
        indent=2,
    )
)
