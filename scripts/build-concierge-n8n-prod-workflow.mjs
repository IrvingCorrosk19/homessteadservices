/**
 * Build production Concierge n8n workflow for shared n8n 2.3.6.
 *
 * - Inbound webhook auth: httpHeaderAuth credential (not $vars secret)
 * - Outbound Homestead tools: HTTP Request + same httpHeaderAuth credential
 * - HOMESTEAD_INTERNAL_BASE: $vars (non-secret config)
 * - No secret values embedded in JSON
 */
import { writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outPath = join(root, "n8n", "homestead-n8n-concierge-turn.prod.json");

const CRED = {
  httpHeaderAuth: {
    id: "REPLACE_AFTER_CREATE",
    name: "Homestead Concierge Internal",
  },
};

const baseExpr = "={{ ($vars.HOMESTEAD_INTERNAL_BASE || 'http://homestead_web:3000').replace(/\\/$/, '') }}";

// Always pin turn/conversation from Normalize Turn. HTTP tool responses strip those
// fields, so $json.turnId is empty on route_decision / upsert / compose hops.
const turnBind =
  "turnId: $('Normalize Turn').item.json.turnId || $json.turnId || $json.body?.turnId, conversationId: $('Normalize Turn').item.json.conversationId || $json.conversationId || $json.body?.conversationId";

function httpTool(id, name, tool, x, y, bodyExtra = "") {
  const body = bodyExtra
    ? `={{ Object.assign({ ${turnBind} }, ${bodyExtra}) }}`
    : `={{ { ${turnBind} } }}`;
  return {
    parameters: {
      method: "POST",
      url: `${baseExpr}/api/internal/concierge/${tool}`,
      authentication: "genericCredentialType",
      genericAuthType: "httpHeaderAuth",
      sendHeaders: true,
      headerParameters: {
        parameters: [{ name: "content-type", value: "application/json" }],
      },
      sendBody: true,
      specifyBody: "json",
      jsonBody: body,
      options: { timeout: 20000, response: { response: { fullResponse: false, neverError: true } } },
    },
    id,
    name,
    type: "n8n-nodes-base.httpRequest",
    typeVersion: 4.2,
    position: [x, y],
    credentials: CRED,
    continueOnFail: true,
  };
}

function setFields(id, name, x, y, assignments) {
  return {
    parameters: {
      mode: "manual",
      duplicateItem: false,
      assignments: {
        assignments: assignments.map((a) => ({
          id: a.id || a.name,
          name: a.name,
          value: a.value,
          type: a.type || "string",
        })),
      },
      options: {},
    },
    id,
    name,
    type: "n8n-nodes-base.set",
    typeVersion: 3.4,
    position: [x, y],
  };
}

const nodes = [
  {
    parameters: {
      httpMethod: "POST",
      path: "homestead-concierge-turn",
      authentication: "headerAuth",
      responseMode: "responseNode",
      options: {},
    },
    id: "ct-webhook",
    name: "Webhook Turn",
    type: "n8n-nodes-base.webhook",
    typeVersion: 2,
    position: [200, 300],
    webhookId: "homestead-concierge-turn",
    credentials: CRED,
  },
  setFields("ct-normalize", "Normalize Turn", 420, 300, [
    {
      name: "turnId",
      value: "={{ $json.body?.turnId || $json.turnId }}",
    },
    {
      name: "conversationId",
      value: "={{ $json.body?.conversationId || $json.conversationId }}",
    },
    {
      name: "executionId",
      value: "={{ $execution.id }}",
    },
  ]),
  httpTool("ct-interpret", "Tool interpret", "interpret", 640, 300),
  httpTool("ct-route", "Tool route_decision", "route_decision", 860, 300),
  {
    parameters: {
      jsCode: `const route = $input.first().json || {};
// HTTP Request may wrap as {body|data|json}; normalize aggressively.
const payload = (route && (route.body || route.data || route.json || route)) || {};
const data = (payload && payload.data) || payload;
const next = String((data && data.nextAction) || payload.nextAction || 'ASK_MISSING');
const missing = (data && data.missing) || [];
const bookHint = (data && data.bookHint) || {};
const pendingConfirmation = (data && data.pendingConfirmation) || '';
const cancelScope = (data && data.cancelScope) || (pendingConfirmation === 'CANCEL_APPOINTMENT' ? 'appointment' : 'request');
const turnId = $('Normalize Turn').item.json.turnId;
const conversationId = $('Normalize Turn').item.json.conversationId;
const executionId = String($('Normalize Turn').item.json.executionId || '');
const switchMap = {
  BUSINESS_CONTACT: 0,
  CANCEL_CONFIRM: 1,
  CANCEL_ASK: 2,
  CANCEL_ALL_ASK: 3,
  CANCEL_ALL_CONFIRM: 4,
  SECOND_SERVICE_ASK: 5,
  HUMAN: 6,
  BOOK: 7,
  RESCHEDULE: 8,
  CHECK_AVAILABILITY: 9,
  DIGITAL_LOCK: 10,
  LOCKOUT: 11,
  UPSERT_AND_CONTINUE: 12,
  ASK_MISSING: 13,
  GREET: 14,
};
const switchIndex = Number.isInteger(switchMap[next]) ? switchMap[next] : 13;
return [{ json: { turnId, conversationId, executionId, nextAction: next, switchIndex, missing, bookHint, pendingConfirmation, cancelScope, routeOk: route.ok !== false && payload.ok !== false } }];`,
    },
    id: "ct-plan",
    name: "Plan nextAction",
    type: "n8n-nodes-base.code",
    typeVersion: 2,
    position: [1080, 300],
  },
  {
    // Switch V1 only allows outputs 0–3; use V3 expression mode for 15 branches.
    parameters: {
      mode: "expression",
      numberOutputs: 15,
      output: "={{ Number($json.switchIndex ?? 13) }}",
    },
    id: "ct-switch",
    name: "Switch nextAction",
    type: "n8n-nodes-base.switch",
    typeVersion: 3.2,
    position: [1300, 300],
  },
];

// Branch helpers: each branch ends with finalize via shared pattern using Set reply then HTTP finalize
function branchReplyCode(id, name, x, y, code) {
  return {
    parameters: { jsCode: code },
    id,
    name,
    type: "n8n-nodes-base.code",
    typeVersion: 2,
    position: [x, y],
  };
}

const finalizeHttp = {
  parameters: {
    method: "POST",
    url: `${baseExpr}/api/internal/concierge/finalize_turn`,
    authentication: "genericCredentialType",
    genericAuthType: "httpHeaderAuth",
    sendHeaders: true,
    headerParameters: {
      parameters: [{ name: "content-type", value: "application/json" }],
    },
    sendBody: true,
    specifyBody: "json",
    jsonBody:
      "={{ { turnId: $('Normalize Turn').item.json.turnId || $json.turnId, conversationId: $('Normalize Turn').item.json.conversationId || $json.conversationId, reply: $json.reply, n8nExecutionId: $json.executionId || $('Normalize Turn').item.json.executionId, kind: $json.kind || $json.nextAction } }}",
    options: { timeout: 20000, response: { response: { neverError: true } } },
  },
  id: "ct-finalize",
  name: "Tool finalize_turn",
  type: "n8n-nodes-base.httpRequest",
  typeVersion: 4.2,
  position: [2200, 300],
  credentials: CRED,
  continueOnFail: true,
};

const ack = {
  parameters: {
    respondWith: "json",
    responseBody:
      "={{ { ok: true, executionId: $json.executionId || $('Normalize Turn').item.json.executionId, turnId: $json.turnId || $('Normalize Turn').item.json.turnId, conversationId: $json.conversationId || $('Normalize Turn').item.json.conversationId, nextAction: $json.nextAction || $json.kind || '', finalized: $json.ok !== false } }}",
    options: { responseCode: 200 },
  },
  id: "ct-ack",
  name: "Ack",
  type: "n8n-nodes-base.respondToWebhook",
  typeVersion: 1,
  position: [2420, 300],
};

// Tool HTTP nodes for branches
const branchNodes = [
  httpTool("ct-bc", "Tool business_contact", "business_contact", 1540, -200),
  branchReplyCode(
    "ct-bc-reply",
    "Reply business_contact",
    1760,
    -200,
    `const r=$input.first().json||{}; const p=$('Plan nextAction').item.json;
return [{json:{...p, kind:p.nextAction, reply:(r.data&&r.data.reply)||'No tengo un contacto comercial verificado.'}}];`,
  ),

  httpTool(
    "ct-cancel-confirm",
    "Tool cancel confirm",
    "cancel",
    1540,
    -40,
    `{ scope: ($json.cancelScope === 'appointment' || $json.pendingConfirmation === 'CANCEL_APPOINTMENT' ? 'appointment' : 'request'), confirm: true }`,
  ),
  branchReplyCode(
    "ct-cancel-confirm-reply",
    "Reply cancel confirm",
    1760,
    -40,
    `const r=$input.first().json||{}; const p=$('Plan nextAction').item.json;
const scope=(p.cancelScope==='appointment'||p.pendingConfirmation==='CANCEL_APPOINTMENT')?'appointment':'request';
const reply=r.ok?(scope==='appointment'?'Listo, cancelé la cita. La solicitud queda abierta si aún la necesitas.':('Cancelé la solicitud '+((r.data&&r.data.publicId)||'')+'.')):('No pude cancelar ('+(r.code||'error')+').');
return [{json:{...p, kind:p.nextAction, reply}}];`,
  ),

  httpTool(
    "ct-cancel-ask",
    "Tool cancel ask",
    "cancel",
    1540,
    120,
    `{ scope: ($json.cancelScope === 'appointment' ? 'appointment' : 'request'), confirm: false }`,
  ),
  branchReplyCode(
    "ct-cancel-ask-reply",
    "Reply cancel ask",
    1760,
    120,
    `const r=$input.first().json||{}; const p=$('Plan nextAction').item.json;
const scope=p.cancelScope==='appointment'?'appointment':'request';
const reply=(r.data&&r.data.awaitingConfirmation)
  ?(scope==='appointment'
    ?'¿Confirmas que cancelo solo la cita? La solicitud queda abierta. Responde sí para confirmar.'
    :'¿Confirmas que cancelo la solicitud completa? Responde sí para confirmar.')
  :(r.message||'¿Confirmas la cancelación?');
return [{json:{...p, kind:p.nextAction, reply}}];`,
  ),

  branchReplyCode(
    "ct-greet-reply",
    "Reply greet",
    1760,
    1880,
    `const p=$('Plan nextAction').item.json;
return [{json:{...p, kind:'GREET', reply:'Hola, soy el asesor virtual de Homestead. ¿En qué servicio te puedo ayudar hoy?'}}];`,
  ),

  httpTool("ct-cancel-all-ask", "Tool cancel_all_ask", "cancel_all_ask", 1540, 280),
  branchReplyCode(
    "ct-cancel-all-ask-reply",
    "Reply cancel_all_ask",
    1760,
    280,
    `const r=$input.first().json||{}; const p=$('Plan nextAction').item.json;
return [{json:{...p, kind:p.nextAction, reply:(r.data&&r.data.reply)||r.message||'No pude listar solicitudes.'}}];`,
  ),

  httpTool("ct-cancel-all-confirm", "Tool cancel_all_confirm", "cancel_all_confirm", 1540, 440),
  branchReplyCode(
    "ct-cancel-all-confirm-reply",
    "Reply cancel_all_confirm",
    1760,
    440,
    `const r=$input.first().json||{}; const p=$('Plan nextAction').item.json;
return [{json:{...p, kind:p.nextAction, reply:(r.data&&r.data.reply)||r.message||'No pude cancelar.'}}];`,
  ),

  httpTool("ct-second", "Tool second_service", "second_service", 1540, 600),
  branchReplyCode(
    "ct-second-reply",
    "Reply second_service",
    1760,
    600,
    `const r=$input.first().json||{}; const p=$('Plan nextAction').item.json;
return [{json:{...p, kind:p.nextAction, reply:(r.data&&r.data.reply)||'¿Seguimos con la solicitud actual o abrimos otra?'}}];`,
  ),

  httpTool("ct-human", "Tool human_handoff", "human_handoff", 1540, 760),
  branchReplyCode(
    "ct-human-reply",
    "Reply human_handoff",
    1760,
    760,
    `const r=$input.first().json||{}; const p=$('Plan nextAction').item.json;
return [{json:{...p, kind:p.nextAction, reply:(r.data&&r.data.reply)||'Dejo tu caso para revisión humana.'}}];`,
  ),

  // BOOK
  httpTool(
    "ct-book",
    "Tool book_appointment",
    "book_appointment",
    1540,
    920,
    `{ date: $json.bookHint?.date, time: $json.bookHint?.time }`,
  ),
  {
    parameters: {
      conditions: {
        boolean: [{ value1: "={{ $json.ok === true }}", value2: true }],
      },
    },
    id: "ct-book-ok",
    name: "Book ok?",
    type: "n8n-nodes-base.if",
    typeVersion: 1,
    position: [1760, 920],
  },
  branchReplyCode(
    "ct-book-ok-reply",
    "Reply book ok",
    1980,
    840,
    `const p=$('Plan nextAction').item.json; const h=p.bookHint||{};
return [{json:{...p, kind:'BOOK', reply:('Quedó reservada la visita para '+(h.date||'')+' '+(h.time||'')+'.').trim()}}];`,
  ),
  httpTool("ct-book-avail", "Tool check_availability after book fail", "check_availability", 1980, 1000),
  httpTool(
    "ct-book-compose",
    "Tool compose_ask slots after book fail",
    "compose_ask",
    2200,
    1000,
    `{ kind: 'slots', toolData: $json.data || $json }`,
  ),
  branchReplyCode(
    "ct-book-fail-reply",
    "Reply book fail",
    2420,
    1000,
    `const composed=$input.first().json||{}; const book=$('Tool book_appointment').item.json||{}; const p=$('Plan nextAction').item.json;
const slotsReply=(composed.data&&composed.data.reply)||'';
const reply=(book.message||'Ese horario ya no está disponible. Tus datos siguen guardados.')+(slotsReply?('\\n\\n'+slotsReply):' ¿Cuál otro te sirve?');
return [{json:{...p, kind:'BOOK', reply}}];`,
  ),

  // RESCHEDULE
  {
    parameters: {
      conditions: {
        boolean: [
          {
            value1: "={{ Boolean($json.bookHint?.date && $json.bookHint?.time) }}",
            value2: true,
          },
        ],
      },
    },
    id: "ct-resched-has",
    name: "Reschedule has slot?",
    type: "n8n-nodes-base.if",
    typeVersion: 1,
    position: [1540, 1160],
  },
  httpTool(
    "ct-resched",
    "Tool reschedule",
    "reschedule",
    1760,
    1080,
    `{ date: $json.bookHint?.date, time: $json.bookHint?.time }`,
  ),
  branchReplyCode(
    "ct-resched-reply",
    "Reply reschedule",
    1980,
    1080,
    `const r=$input.first().json||{}; const p=$('Plan nextAction').item.json; const h=p.bookHint||{};
const reply=r.ok?('Reprogramé la visita para '+h.date+' '+h.time+'.'):(r.message||'No pude reprogramar; la cita anterior se conserva.');
return [{json:{...p, kind:'RESCHEDULE', reply}}];`,
  ),
  httpTool("ct-resched-avail", "Tool check_availability reschedule", "check_availability", 1760, 1240),
  httpTool(
    "ct-resched-compose",
    "Tool compose_ask slots reschedule",
    "compose_ask",
    1980,
    1240,
    `{ kind: 'slots', toolData: $json.data || $json }`,
  ),
  branchReplyCode(
    "ct-resched-ask-reply",
    "Reply reschedule ask",
    2200,
    1240,
    `const r=$input.first().json||{}; const p=$('Plan nextAction').item.json;
return [{json:{...p, kind:'RESCHEDULE', reply:(r.data&&r.data.reply)||'¿Qué nuevo horario te sirve?'}}];`,
  ),

  // CHECK_AVAILABILITY
  httpTool("ct-upsert-avail", "Tool upsert before availability", "upsert_request", 1540, 1400),
  httpTool("ct-avail", "Tool check_availability", "check_availability", 1760, 1400),
  httpTool(
    "ct-avail-compose",
    "Tool compose_ask slots",
    "compose_ask",
    1980,
    1400,
    `{ kind: 'slots', toolData: $json.data || $json }`,
  ),
  branchReplyCode(
    "ct-avail-reply",
    "Reply availability",
    2200,
    1400,
    `const r=$input.first().json||{}; const p=$('Plan nextAction').item.json;
return [{json:{...p, kind:'CHECK_AVAILABILITY', reply:(r.data&&r.data.reply)||'No veo horarios libres.'}}];`,
  ),

  // DIGITAL_LOCK
  httpTool("ct-upsert-dl", "Tool upsert digital_lock", "upsert_request", 1540, 1560),
  httpTool("ct-compose-dl", "Tool compose_ask digital_lock", "compose_ask", 1760, 1560, `{ kind: 'digital_lock' }`),
  branchReplyCode(
    "ct-dl-reply",
    "Reply digital_lock",
    1980,
    1560,
    `const r=$input.first().json||{}; const p=$('Plan nextAction').item.json;
return [{json:{...p, kind:'DIGITAL_LOCK', reply:(r.data&&r.data.reply)||'Para cerradura digital necesito fotos y contacto.'}}];`,
  ),

  // LOCKOUT
  httpTool("ct-upsert-lo", "Tool upsert lockout", "upsert_request", 1540, 1720),
  httpTool(
    "ct-compose-lo",
    "Tool compose_ask lockout",
    "compose_ask",
    1760,
    1720,
    `{ kind: 'lockout', toolData: $json.data || $json }`,
  ),
  branchReplyCode(
    "ct-lo-reply",
    "Reply lockout",
    1980,
    1720,
    `const r=$input.first().json||{}; const p=$('Plan nextAction').item.json;
return [{json:{...p, kind:'LOCKOUT', reply:(r.data&&r.data.reply)||'Para la apertura necesito teléfono y zona.'}}];`,
  ),

  // UPSERT_AND_CONTINUE
  httpTool("ct-upsert", "Tool upsert_request", "upsert_request", 1540, 1880),
  {
    parameters: {
      conditions: { boolean: [{ value1: "={{ $json.ok === true }}", value2: true }] },
    },
    id: "ct-upsert-ok",
    name: "Upsert ok?",
    type: "n8n-nodes-base.if",
    typeVersion: 1,
    position: [1760, 1880],
  },
  httpTool(
    "ct-compose-folio",
    "Tool compose_ask folio",
    "compose_ask",
    1980,
    1800,
    `{ kind: 'folio_continue', toolData: $json.data || $json }`,
  ),
  branchReplyCode(
    "ct-folio-reply",
    "Reply folio",
    2200,
    1800,
    `const r=$input.first().json||{}; const p=$('Plan nextAction').item.json;
return [{json:{...p, kind:'UPSERT_AND_CONTINUE', reply:(r.data&&r.data.reply)||'Seguimos con tu solicitud.'}}];`,
  ),
  httpTool(
    "ct-compose-missing-up",
    "Tool compose_ask missing after upsert fail",
    "compose_ask",
    1980,
    1960,
    `{ kind: 'missing', toolData: { missing: $('Plan nextAction').item.json.missing, code: $json.code } }`,
  ),
  branchReplyCode(
    "ct-missing-up-reply",
    "Reply missing after upsert",
    2200,
    1960,
    `const r=$input.first().json||{}; const p=$('Plan nextAction').item.json;
return [{json:{...p, kind:'ASK_MISSING', reply:(r.data&&r.data.reply)||'Me faltan algunos datos para registrar la solicitud.'}}];`,
  ),

  // fallback ASK_MISSING
  httpTool(
    "ct-compose-missing",
    "Tool compose_ask missing",
    "compose_ask",
    1540,
    2120,
    `{ kind: 'missing', toolData: { missing: $json.missing } }`,
  ),
  branchReplyCode(
    "ct-missing-reply",
    "Reply missing",
    1760,
    2120,
    `const r=$input.first().json||{}; const p=$('Plan nextAction').item.json;
return [{json:{...p, kind:'ASK_MISSING', reply:(r.data&&r.data.reply)||'Cuéntame un poco más (zona y teléfono) para dejarte registrada.'}}];`,
  ),

  finalizeHttp,
  ack,
];

nodes.push(...branchNodes);

const connections = {
  "Webhook Turn": { main: [[{ node: "Normalize Turn", type: "main", index: 0 }]] },
  "Normalize Turn": { main: [[{ node: "Tool interpret", type: "main", index: 0 }]] },
  "Tool interpret": { main: [[{ node: "Tool route_decision", type: "main", index: 0 }]] },
  "Tool route_decision": { main: [[{ node: "Plan nextAction", type: "main", index: 0 }]] },
  "Plan nextAction": { main: [[{ node: "Switch nextAction", type: "main", index: 0 }]] },
  "Switch nextAction": {
    main: [
      [{ node: "Tool business_contact", type: "main", index: 0 }],
      [{ node: "Tool cancel confirm", type: "main", index: 0 }],
      [{ node: "Tool cancel ask", type: "main", index: 0 }],
      [{ node: "Tool cancel_all_ask", type: "main", index: 0 }],
      [{ node: "Tool cancel_all_confirm", type: "main", index: 0 }],
      [{ node: "Tool second_service", type: "main", index: 0 }],
      [{ node: "Tool human_handoff", type: "main", index: 0 }],
      [{ node: "Tool book_appointment", type: "main", index: 0 }],
      [{ node: "Reschedule has slot?", type: "main", index: 0 }],
      [{ node: "Tool upsert before availability", type: "main", index: 0 }],
      [{ node: "Tool upsert digital_lock", type: "main", index: 0 }],
      [{ node: "Tool upsert lockout", type: "main", index: 0 }],
      [{ node: "Tool upsert_request", type: "main", index: 0 }],
      [{ node: "Tool compose_ask missing", type: "main", index: 0 }],
      [{ node: "Reply greet", type: "main", index: 0 }],
    ],
  },
  "Tool business_contact": { main: [[{ node: "Reply business_contact", type: "main", index: 0 }]] },
  "Reply business_contact": { main: [[{ node: "Tool finalize_turn", type: "main", index: 0 }]] },
  "Tool cancel confirm": { main: [[{ node: "Reply cancel confirm", type: "main", index: 0 }]] },
  "Reply cancel confirm": { main: [[{ node: "Tool finalize_turn", type: "main", index: 0 }]] },
  "Tool cancel ask": { main: [[{ node: "Reply cancel ask", type: "main", index: 0 }]] },
  "Reply cancel ask": { main: [[{ node: "Tool finalize_turn", type: "main", index: 0 }]] },
  "Reply greet": { main: [[{ node: "Tool finalize_turn", type: "main", index: 0 }]] },
  "Tool cancel_all_ask": { main: [[{ node: "Reply cancel_all_ask", type: "main", index: 0 }]] },
  "Reply cancel_all_ask": { main: [[{ node: "Tool finalize_turn", type: "main", index: 0 }]] },
  "Tool cancel_all_confirm": { main: [[{ node: "Reply cancel_all_confirm", type: "main", index: 0 }]] },
  "Reply cancel_all_confirm": { main: [[{ node: "Tool finalize_turn", type: "main", index: 0 }]] },
  "Tool second_service": { main: [[{ node: "Reply second_service", type: "main", index: 0 }]] },
  "Reply second_service": { main: [[{ node: "Tool finalize_turn", type: "main", index: 0 }]] },
  "Tool human_handoff": { main: [[{ node: "Reply human_handoff", type: "main", index: 0 }]] },
  "Reply human_handoff": { main: [[{ node: "Tool finalize_turn", type: "main", index: 0 }]] },
  "Tool book_appointment": { main: [[{ node: "Book ok?", type: "main", index: 0 }]] },
  "Book ok?": {
    main: [
      [{ node: "Reply book ok", type: "main", index: 0 }],
      [{ node: "Tool check_availability after book fail", type: "main", index: 0 }],
    ],
  },
  "Reply book ok": { main: [[{ node: "Tool finalize_turn", type: "main", index: 0 }]] },
  "Tool check_availability after book fail": {
    main: [[{ node: "Tool compose_ask slots after book fail", type: "main", index: 0 }]],
  },
  "Tool compose_ask slots after book fail": {
    main: [[{ node: "Reply book fail", type: "main", index: 0 }]],
  },
  "Reply book fail": { main: [[{ node: "Tool finalize_turn", type: "main", index: 0 }]] },
  "Reschedule has slot?": {
    main: [
      [{ node: "Tool reschedule", type: "main", index: 0 }],
      [{ node: "Tool check_availability reschedule", type: "main", index: 0 }],
    ],
  },
  "Tool reschedule": { main: [[{ node: "Reply reschedule", type: "main", index: 0 }]] },
  "Reply reschedule": { main: [[{ node: "Tool finalize_turn", type: "main", index: 0 }]] },
  "Tool check_availability reschedule": {
    main: [[{ node: "Tool compose_ask slots reschedule", type: "main", index: 0 }]],
  },
  "Tool compose_ask slots reschedule": {
    main: [[{ node: "Reply reschedule ask", type: "main", index: 0 }]],
  },
  "Reply reschedule ask": { main: [[{ node: "Tool finalize_turn", type: "main", index: 0 }]] },
  "Tool upsert before availability": {
    main: [[{ node: "Tool check_availability", type: "main", index: 0 }]],
  },
  "Tool check_availability": { main: [[{ node: "Tool compose_ask slots", type: "main", index: 0 }]] },
  "Tool compose_ask slots": { main: [[{ node: "Reply availability", type: "main", index: 0 }]] },
  "Reply availability": { main: [[{ node: "Tool finalize_turn", type: "main", index: 0 }]] },
  "Tool upsert digital_lock": {
    main: [[{ node: "Tool compose_ask digital_lock", type: "main", index: 0 }]],
  },
  "Tool compose_ask digital_lock": { main: [[{ node: "Reply digital_lock", type: "main", index: 0 }]] },
  "Reply digital_lock": { main: [[{ node: "Tool finalize_turn", type: "main", index: 0 }]] },
  "Tool upsert lockout": { main: [[{ node: "Tool compose_ask lockout", type: "main", index: 0 }]] },
  "Tool compose_ask lockout": { main: [[{ node: "Reply lockout", type: "main", index: 0 }]] },
  "Reply lockout": { main: [[{ node: "Tool finalize_turn", type: "main", index: 0 }]] },
  "Tool upsert_request": { main: [[{ node: "Upsert ok?", type: "main", index: 0 }]] },
  "Upsert ok?": {
    main: [
      [{ node: "Tool compose_ask folio", type: "main", index: 0 }],
      [{ node: "Tool compose_ask missing after upsert fail", type: "main", index: 0 }],
    ],
  },
  "Tool compose_ask folio": { main: [[{ node: "Reply folio", type: "main", index: 0 }]] },
  "Reply folio": { main: [[{ node: "Tool finalize_turn", type: "main", index: 0 }]] },
  "Tool compose_ask missing after upsert fail": {
    main: [[{ node: "Reply missing after upsert", type: "main", index: 0 }]],
  },
  "Reply missing after upsert": { main: [[{ node: "Tool finalize_turn", type: "main", index: 0 }]] },
  "Tool compose_ask missing": { main: [[{ node: "Reply missing", type: "main", index: 0 }]] },
  "Reply missing": { main: [[{ node: "Tool finalize_turn", type: "main", index: 0 }]] },
  "Tool finalize_turn": { main: [[{ node: "Ack", type: "main", index: 0 }]] },
};

const wf = {
  name: "HOMESTEAD — Concierge Turn Coordinator (prod v2)",
  active: false,
  nodes,
  connections,
  settings: {
    executionOrder: "v1",
    saveManualExecutions: true,
    callerPolicy: "workflowsFromSameOwner",
  },
  meta: {
    templateCredsSetupCompleted: false,
    homesteadNotes: [
      "SHARED n8n 2.3.6: inbound Webhook authentication = httpHeaderAuth credential 'Homestead Concierge Internal'.",
      "Outbound tools: HTTP Request + same httpHeaderAuth (header name x-homestead-internal-secret).",
      "Config var only: $vars.HOMESTEAD_INTERNAL_BASE (e.g. http://homestead_web:3000).",
      "Do NOT store CONCIERGE_INTERNAL_SECRET in $vars or workflow JSON — use Credentials.",
      "After import: create Header Auth credential, set its id on all credential refs, then activate.",
      "Import inactive; do not modify Telegram/Content/Control Push workflows.",
    ],
  },
};

const out = JSON.stringify(wf, null, 2);
if (out.includes("$vars.CONCIERGE_INTERNAL_SECRET")) {
  console.error("FAIL: secret must not use $vars");
  process.exit(1);
}
if (!out.includes("httpHeaderAuth") || !out.includes("headerAuth")) {
  console.error("FAIL: header auth credential wiring missing");
  process.exit(1);
}
if (!out.includes("$vars.HOMESTEAD_INTERNAL_BASE")) {
  console.error("FAIL: HOMESTEAD_INTERNAL_BASE $vars missing");
  process.exit(1);
}
writeFileSync(outPath, `${out}\n`, "utf8");
console.log("Wrote", outPath);
console.log("credential_name=Homestead Concierge Internal header=x-homestead-internal-secret");
console.log("active=false REPLACE_AFTER_CREATE id placeholders remain");
