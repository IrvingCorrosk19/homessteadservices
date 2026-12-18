# SSH access — BLOCKED (2026-10-16)

## Exact result

```
root@164.68.99.83: Permission denied (publickey,password).
```

Checked (presence only; no secrets printed):

| Method | Result |
| --- | --- |
| OpenSSH BatchMode publickey | Permission denied |
| `VPS_SSH_PASSWORD` env | unset |
| Pageant | not running |
| PuTTY saved sessions | none |
| `~/.ssh/id_ed25519` / `id_rsa` | absent |
| `.ppk` in user profile (non-node_modules) | none found |
| Windows cmdkey targets | Microsoft/Git only — no VPS host entry |

Host is known in `~/.ssh/known_hosts` (`164.68.99.83`).

## Exact action required (operator)

Pick **one** and notify this agent when ready (do not paste the secret into chat if avoidable):

1. **Preferred — SSH key**  
   - Generate or use an existing ed25519 key.  
   - Install the **public** key in `/root/.ssh/authorized_keys` on the VPS.  
   - Place the private key at `%USERPROFILE%\.ssh\id_ed25519` (or set `IdentityFile` in `%USERPROFILE%\.ssh\config` for `Host 164.68.99.83`).  
   - Confirm locally: `ssh -o BatchMode=yes root@164.68.99.83 "echo SSH_KEY_OK"`.

2. **Or — session password via env (not committed)**  
   - In the agent/terminal session only:  
     `$env:VPS_SSH_PASSWORD = '<current root password>'`  
   - Or start **Pageant** with the authorized `.ppk`.  
   - Then ask to retry Phase 0 backup + `verify-n8n-vars-readonly.sh`.

Until SSH works: **no VPS backup, no live `$vars`/credential probe, no production change.**
