# Registro de build limpio — `eef0bfb`

| Campo | Valor |
|-------|--------|
| SHA completo | `eef0bfbaa59e31c0e906eb0760e24e29d30392ff` |
| Checkout | worktree `C:\Proyectos\homestead-deploy-candidate-eef0bfb` |
| Estado limpio | `git status --porcelain` vacío |
| Typecheck | `npx tsc --noEmit` → exit **0** (`typecheck.log`) |
| Next local | falla sharp-win32 (host); no defecto de fuente |
| Comando build prod | en VPS: extract git archive → `docker compose --project-name homestead-candidate-eef0bfb build homestead_web` |
| Overlays | **none** |
| Image ID | `sha256:535037c763c6372b9b120bb4a7c26734d681a550532ed22cff677082f8b231e7` |
| Tag | `candidate-eef0bfb` / `candidate-eef0bfb-20261017-220218` |
| Registry digest | no aplica |
| Identificación runtime | `/opt/apps/homestead/DEPLOYED_SHA` al activar + tag/image id |

## Runtime fuera de imagen

Compose/env host suministra: `DATA_DIR`, `OPENAI_*`, `CONCIERGE_INTERNAL_SECRET`, webhooks n8n, flags Concierge, credenciales admin.  
Volumen SQLite montado; no bake de DB ni `.env` en capas de imagen (`packaging-scan.txt`).
