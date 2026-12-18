# Paquete de revisión externa — estabilización Homestead Control

Fecha del paquete: **2026-10-03**.

## Índice

| Carpeta / archivo | Contenido |
| --- | --- |
| `00-informe/INFORME-ESTABILIZACION-HOMESTEAD-CONTROL.md` | Informe completo: resultados, pendientes, commits, gap deploy |
| `01-diff/` | Patches vs commit base `35080a0` + archivos nuevos |
| `02-evidencia/` | Capturas A06 y JSON de pruebas (sanitizados) |
| `03-entorno/ENTORNO.md` | APK, URL, commits, estado de despliegue |
| `04-archivos/` | Manifiesto y causa raíz por archivo |

## Commits

- **Base:** `35080a0e92a8030ec393733545e7d7f2057b15e8`
- **Final:** sin commit (working tree); este ZIP es el snapshot de revisión

## Exclusiones deliberadas

APK, builds, `node_modules`, `.env`, keystores, bases de datos, contraseñas, tokens, `login.json`, dumps UI XML.
