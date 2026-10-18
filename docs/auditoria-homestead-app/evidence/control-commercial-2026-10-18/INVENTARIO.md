# Inventario comercial — Homestead Control (2026-10-18)

| Función | Estado | Reutilización |
|---|---|---|
| Clientes (`revenue_customers`) | Existe | Upsert vía `ingestCanonicalLead` al abrir comercial |
| Solicitudes HS + estados ops | Existe | Sin mezclar con etapa comercial |
| Pipeline revenue (Telegram) | Existe / parcial | Conservado; Control usa `commercial_stage` separado |
| Cotizaciones `revenue_quotes` | Existe / parcial | Ampliado: líneas, impuestos opcionales, versión, actor |
| Follow-ups `revenue_followups` | Existe | Motivo `CONTROL_FOLLOWUP` desde APK |
| Historial contactos | Parcial → existe | Nueva `revenue_contact_log` + auditoría SR |
| Agenda / assignedTo | Existe | Independiente de cotización aceptada |
| Importes cobrados / costos | Parcial (jobs) | No inventados; funnel solo cotizado vs aceptado |
| Origen / UTM | Existe | Etiqueta Facebook/IG/WA/web/referido/desconocido |
| Roles admin vs técnico | Parcial | Un solo admin session hoy; gate `requireAdmin*` |
| APK detalle contacto WA/tel | Existe (PASS A06) | Conservado; + registro explícito de contacto |
| APIs Control comerciales | Faltaba → añadido | `/commercial`, `/quotes`, `queue=`, `/commercial/summary` |
