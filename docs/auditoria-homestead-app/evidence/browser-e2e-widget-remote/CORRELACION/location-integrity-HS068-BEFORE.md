# BEFORE — HS-2026-000068 location integrity defect

**Source:** `CORRELACION/cancel-scopes-browser-HS068.json` (captura del cierre fcbfb81)

## Cliente dijo
- Problema: `Hola, tengo una fuga en el lavamanos de la cocina`
- Residencia: `Soy Clara Browser, teléfono …, vivo en San Francisco apto 4`

## Conversación (state)
| Campo | Valor erróneo |
|-------|----------------|
| `location` | `El Lavamanos De La Cocina` |
| `facts.location` | `El Lavamanos De La Cocina` |
| `factConfidence.location` | `EXPLICIT` |
| `facts.unit` / `apartment` | `4` (sí se capturó) |
| `problem` | fuga en lavamanos (correcto) |

## Solicitud HS-2026-000068 (también afectada)
- `facts_json.location` = `El Lavamanos De La Cocina`
- `message` contiene `Zona: El Lavamanos De La Cocina`
- Unidad 4 presente; **San Francisco ausente**

## Alcance
Error en **conversación y HS** (no solo state efímero).
