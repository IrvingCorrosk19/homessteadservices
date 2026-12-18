# TRAZA CASO HS-2026-000141 (solo lectura, sanitizada)

**Conversación:** `f3c7f89e-…961b`  
**Folio:** `HS-2026-000141`  
**Motor:** `n8n` (remoto)  
**Fuente:** SQLite VPS `concierge_messages` + `concierge_turns.reply_json` + estado final  
**PII:** nombre/teléfono/dirección precisa omitidos (`[phone]`, zona genérica)

### Limitación de trazas

- **Hay** `nextAction`, `n8nExecutionId`, reply final y user_text por turno (8 turns).
- **No hay** dump nodo-a-nodo de ejecuciones n8n en este paquete (no se exportaron executionData).
- **No hay** log por tool (`interpret` payload completo) más allá de lo inferible por `nextAction` + código.
- Donde diga **Hipótesis**, no está en `reply_json`.

### Nota de despliegue

| Turno | UTC | vs imagen web `Created=2026-10-17T07:48:10Z` |
|-------|-----|-----------------------------------------------|
| Primer `hola` | 06:57:18Z | **Anterior** a la imagen actual |
| Resto del caso | 20:44–20:46Z | **Posterior** a la imagen actual |

---

## Turno 0 — `hola` (06:57)

| Campo | Valor |
|-------|--------|
| Mensaje sanitizado | `hola` |
| turn_id | `70b889b7-…` |
| n8nExecutionId | `9782` |
| nextAction | **`ASK_MISSING`** |
| Llamada a IA | **No** (path compose/plantilla; `modelCalled` no aparece true) |
| Herramienta dominante | interpret → route → compose_ask missing |
| Respuesta final | `Para completar el registro, ¿me compartes un teléfono de contacto?` |
| Estado posterior (inferido) | sin need, sin phone — **plantilla registro/teléfono** |

**Análisis:** Comprobado que GREET **no** se eligió. Hipótesis: build anterior a `hasActionableNeed` / greetingOnly, o estado residual. No se inventa el state_json exacto pre-turno (no versionado en messages).

---

## Turno 1 — `hola` (20:44)

| Campo | Valor |
|-------|--------|
| Mensaje | `hola` |
| turn_id | `b35c4dfc-…` |
| n8nExecutionId | `9979` |
| nextAction | **`GREET`** |
| IA | No |
| Respuesta | `Hola, soy el asesor de Homestead. ¿En qué servicio te puedo ayudar hoy?` |
| Estado | sin lead; saludo abierto |

**Por qué difiere del primer hola:** imagen/código distinto (comprobado por timestamps) + `greetingOnly` → GREET cuando no hay problem/lead.

---

## Turno 2 — lavamanos

| Campo | Valor |
|-------|--------|
| Mensaje | `tengo un problema con mi lava manos` |
| turn_id | `fc093d87-…` |
| n8nExecutionId | `9980` |
| nextAction | **`ASK_MISSING`** |
| Hechos (estado final / extract) | `problem`≈lavamanos; servicio plomería detectado |
| IA | No |
| Respuesta | “Voy recopilando…” + pide **teléfono** (con deferral) |

**Por qué pasa a contacto:** Con need accionable, `missing` incluye phone antes de zona si aún no VALID — **comportamiento de gates de upsert**, no de “no entendió el problema”. El problema **sí** se guardó (comprobado en state final).

---

## Turno 3 — teléfono

| Campo | Valor |
|-------|--------|
| Mensaje | `[phone]` |
| nextAction | `ASK_MISSING` |
| n8nExecutionId | `9981` |
| Respuesta | pide **zona/barrio** |
| Estado | `contactStatus=VALID` |

---

## Turno 4 — “como sabes que es obarrio?”

| Campo | Valor |
|-------|--------|
| Mensaje | `como sabes que es obarrio?` |
| nextAction | **`ASK_MISSING`** |
| n8nExecutionId | `9982` |
| IA | No |
| Respuesta | misma plantilla de zona + “Voy recopilando…” |

**Comprobado:** la pregunta meta **no** cambió `nextAction` ni produjo respuesta ops distinta.  
**Hipótesis (código):** `answerOperationsQuestion` no hizo `handled=true` (typo “obarrio” / no match FAQ) → `chooseNextQuestion` re-pide `location` porque sigue faltando zona.

---

## Turno 5 — zona → create HS

| Campo | Valor |
|-------|--------|
| Mensaje | `estoy en san miguelito` |
| nextAction | **`UPSERT_AND_CONTINUE`** |
| n8nExecutionId | `9983` |
| Herramienta | `upsert_request` (+ compose folio) |
| Respuesta | `Quedó registrada HS-2026-000141 de plomería…` + pregunta día/franja |
| DB | SR NEW; outbox automation + control_push **DELIVERED** |
| Cita | ninguna |

---

## Turno 6 — “te oarece manana a las 3 de la atre”

| Campo | Valor |
|-------|--------|
| Mensaje | `te oarece manana a las 3 de la atre` |
| nextAction | **`ASK_MISSING`** (no `CHECK_AVAILABILITY`) |
| n8nExecutionId | `9986` |
| preferredDate/Time en reply card | `when: ""` |
| offeredSlots | `[]` / `awaitingSlotSelection: false` |
| Respuesta | otra vez: ¿Qué día y franja…? |

**Comprobado:** no avanzó a disponibilidad.  
**Hecho de código alineado:** `wantsSlots` exige `mañana` (con tilde) u otras palabras; `manana` no califica. “a las 3” sin match de slot ofrecido → no BOOK.

---

## Turno 7 — `manana`

| Campo | Valor |
|-------|--------|
| Mensaje | `manana` |
| nextAction | **`ASK_MISSING`** |
| n8nExecutionId | `9987` |
| Respuesta | idéntica pregunta día/franja |

**Comprobado:** repetición sin progreso de agenda.

---

## Comportamientos pedidos — veredicto

| Comportamiento | Veredicto |
|----------------|-----------|
| 1er hola pide teléfono; 2º hola saluda | **Demostrado** (turns + nextAction distintos; 1er turn pre-imagen) |
| “problema lavamanos” pasa a contacto | **Demostrado** (ASK_MISSING → phone tras need) |
| Pregunta barrio ignorada | **Demostrado** a nivel de respuesta (repite zona); causa exacta ops-miss = **hipótesis fuerte por código** |
| “Mañana a las 3…” no va a disponibilidad | **Demostrado** (`nextAction≠CHECK_AVAILABILITY`, sin slots) |
| “Mañana” repite pregunta | **Demostrado** |

---

## Evidence files

- Script inspect: `deploy/vps/readonly-inspect-hs141.py` (en repo; salida capturada en sesión)
- Turns: `deploy/vps/readonly-turns-hs141-host.py`
- Este documento es la versión sanitizada para revisión externa.
