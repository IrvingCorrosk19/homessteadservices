# Phone-loop fix evidence 2026-10-17T00-35-13

Base: http://127.0.0.1:3095

## Results
- PASS A-caso-real-1 · {"t1_done":true,"t2_done":true,"no_hammer_t2":true,"acknowledges":true,"property":true,"duration":true,"deferred":true,"not_fake_folio":true,"different_from_t1":true}
- PASS A-caso-real-2 · {"t1_done":true,"t2_done":true,"no_hammer_t2":true,"acknowledges":true,"property":true,"duration":true,"deferred":true,"not_fake_folio":true,"different_from_t1":true}
- PASS A-caso-real-3 · {"t1_done":true,"t2_done":true,"no_hammer_t2":true,"acknowledges":true,"property":true,"duration":true,"deferred":true,"not_fake_folio":true,"different_from_t1":true}
- PASS B-tres-detalles · {"no_hammer":true,"uses_facts":true,"deferred":true}
- PASS C-precio · {"answers_price":true,"no_invented_price":true,"no_hammer":true}
- PASS D-rechaza-telefono · {"respects":true,"deferred":true,"useful":true}
- PASS E-todo-junto · {"phone_valid":true,"has_location":true,"no_reask_phone":true,"progressed":true}
- FAIL F-correccion · {"phone_corrected":true,"location_corrected":false}
- PASS G-segundo-servicio · {"asks_choice":true,"no_silent_replace":true}
- PASS H-agendar · {"phone_ok":true,"advances":true,"no_fake_confirm":true}

## Before (defect — historical)
See prior evidence: bot repeated «Para completar el registro, ¿me compartes un teléfono de contacto?»
Root cause: `toolComposeAsk` kind=missing hardcoded phone template; n8n ASK_MISSING → compose_ask → finalize; **no model call**.

## After transcripts
### A-caso-real-1
- **U:** Tengo una fuga de agua en el baño, parece de plomería debajo del lavamanos.
- **A:** Anoto: debajo del lavamanos. Voy recopilando los datos para coordinar; Para que el equipo pueda contactarte y coordinar la visita, ¿me compartes un teléfono? Si prefieres darlo después, dímelo y seguimos con lo demás.
- status=DONE engine=n8n http=200
- **U:** Antes del teléfono: es un apartamento y la fuga empezó ayer en la noche.
- **A:** Anoto apartamento y empezó ayer en la noche. Voy recopilando los datos para coordinar; Sin problema con el teléfono por ahora. Cuando quieras coordinar la visita, un número nos sirve para confirmar contigo. ¿Prefieres dejarme la zona, o retomar más tarde?
- status=DONE engine=n8n http=200

### A-caso-real-2
- **U:** Tengo una fuga de agua en el baño, parece de plomería debajo del lavamanos.
- **A:** Anoto: debajo del lavamanos. Voy recopilando los datos para coordinar; Para que el equipo pueda contactarte y coordinar la visita, ¿me compartes un teléfono? Si prefieres darlo después, dímelo y seguimos con lo demás.
- status=DONE engine=n8n http=200
- **U:** Antes del teléfono: es un apartamento y la fuga empezó ayer en la noche.
- **A:** Anoto apartamento y empezó ayer en la noche. Voy recopilando los datos para coordinar; Sin problema con el teléfono por ahora. Cuando quieras coordinar la visita, un número nos sirve para confirmar contigo. ¿Prefieres dejarme la zona, o retomar más tarde?
- status=DONE engine=n8n http=200

### A-caso-real-3
- **U:** Tengo una fuga de agua en el baño, parece de plomería debajo del lavamanos.
- **A:** Anoto: debajo del lavamanos. Voy recopilando los datos para coordinar; Para que el equipo pueda contactarte y coordinar la visita, ¿me compartes un teléfono? Si prefieres darlo después, dímelo y seguimos con lo demás.
- status=DONE engine=n8n http=200
- **U:** Antes del teléfono: es un apartamento y la fuga empezó ayer en la noche.
- **A:** Anoto apartamento y empezó ayer en la noche. Voy recopilando los datos para coordinar; Sin problema con el teléfono por ahora. Cuando quieras coordinar la visita, un número nos sirve para confirmar contigo. ¿Prefieres dejarme la zona, o retomar más tarde?
- status=DONE engine=n8n http=200

### B-tres-detalles
- **U:** Hay una fuga de plomería debajo del lavamanos
- **A:** Anoto: debajo del lavamanos. Voy recopilando los datos para coordinar; Para que el equipo pueda contactarte y coordinar la visita, ¿me compartes un teléfono? Si prefieres darlo después, dímelo y seguimos con lo demás.
- status=DONE engine=n8n http=200
- **U:** Es un apartamento, empezó anoche, y está en el baño principal. Todavía no el teléfono.
- **A:** Anoto apartamento y empezó ayer en la noche. Voy recopilando los datos para coordinar; Sin problema con el teléfono por ahora. Cuando quieras coordinar la visita, un número nos sirve para confirmar contigo. ¿Prefieres dejarme la zona, o retomar más tarde?
- status=DONE engine=n8n http=200

### C-precio
- **U:** Necesito plomería por una fuga en el baño
- **A:** Anoto: en el baño. Voy recopilando los datos para coordinar; Para que el equipo pueda contactarte y coordinar la visita, ¿me compartes un teléfono? Si prefieres darlo después, dímelo y seguimos con lo demás.
- status=DONE engine=n8n http=200
- **U:** ¿Cuánto cuesta? Aún no te doy mi número.
- **A:** Anoto: en el baño. Voy recopilando los datos para coordinar; El costo depende del diagnóstico en sitio; no hay una tarifa publicada. El técnico te confirma el alcance antes de trabajar. Cuando quieras seguimos con la coordinación; no hace falta el teléfono en este momento.
- status=DONE engine=n8n http=200

### D-rechaza-telefono
- **U:** Tengo fuga de agua debajo del lavamanos
- **A:** Anoto: debajo del lavamanos. Voy recopilando los datos para coordinar; Para que el equipo pueda contactarte y coordinar la visita, ¿me compartes un teléfono? Si prefieres darlo después, dímelo y seguimos con lo demás.
- status=DONE engine=n8n http=200
- **U:** Todavía no quiero dar mi número.
- **A:** Anoto: debajo del lavamanos. Voy recopilando los datos para coordinar; ¿En qué zona o barrio estás? Con eso el equipo puede orientarte mejor.
- status=DONE engine=n8n http=200

### E-todo-junto
- **U:** Soy Ana Prueba, teléfono 61112233, estoy en San Francisco, tengo fuga debajo del lavamanos desde ayer
- **A:** Quedó registrada HS-2026-000042 de plomería. Seguimos con lo que haga falta. Anoto que empezó ayer y debajo del lavamanos. ¿Quieres que preparemos la solicitud con lo que ya tengo, o prefieres indicar un horario de visita?
- status=DONE engine=n8n http=200

### F-correccion
- **U:** Fuga en baño, me llamo Luis Prueba, tel 61110000, en Bethania
- **A:** Quedó registrada HS-2026-000043 de plomería. Seguimos con lo que haga falta. ¿Quieres que preparemos la solicitud con lo que ya tengo, o prefieres indicar un horario de visita?
- status=DONE engine=n8n http=200
- **U:** perdón el correcto es 62220000 y estoy en Costa del Este
- **A:** ¿Quieres que preparemos la solicitud con lo que ya tengo, o prefieres indicar un horario de visita?
- status=DONE engine=n8n http=200

### G-segundo-servicio
- **U:** Soy Marta Prueba tel 63334455 en Paitilla, fuga de plomería debajo del lavamanos
- **A:** Quedó registrada HS-2026-000044 de plomería. Seguimos con lo que haga falta. Anoto: debajo del lavamanos. ¿Quieres que preparemos la solicitud con lo que ya tengo, o prefieres indicar un horario de visita?
- status=DONE engine=n8n http=200
- **U:** también necesito un electricista por un tomacorriente
- **A:** Ya tienes una solicitud activa de Plomería (HS-2026-000044). ¿Quieres (1) seguir con esa, o (2) abrir otra de Electricidad? No reemplazo la primera sin que lo confirmes.
- status=DONE engine=n8n http=200

### H-agendar
- **U:** Quiero agendar plomería, soy Pedro Prueba, 64445566, en Obarrio, fuga lavamanos. Agendemos ya.
- **A:** Estos horarios están libres ahora (se revalidan al reservar):
1) sábado, 17 oct, 10:00 a. m.
2) sábado, 17 oct, 12:00 p. m.
3) sábado, 17 oct, 2:00 p. m.
4) sábado, 17 oct, 4:00 p. m.
¿Cuál te queda mejor?
- status=DONE engine=n8n http=200
