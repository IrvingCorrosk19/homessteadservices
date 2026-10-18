import { classifyPhone, extractEmbeddedPhone, looksLikePhoneAttempt } from "@/lib/phone";
import type { ConversationState } from "@/lib/concierge-store";
import { parseClock } from "@/lib/concierge-datetime";
import {
  detectExplicitCorrection,
  isValidPersonName,
  mergeConfirmedFacts,
  sanitizeInferredUnit,
} from "@/lib/concierge/canonical-state";
import {
  applyLocationCorrection,
  choosePrimary,
  detectServices,
  detectUrgency,
  detectUnknownOpportunity,
  mergeDetectedServices,
} from "@/lib/concierge/playbook-engine";
import {
  isLocationExplicitCorrection,
  isScheduleOrTimeOnlyMessage,
  looksLikeScheduleLocationCandidate,
} from "@/lib/concierge/schedule-phrases";
import { getPlaybook } from "@/lib/concierge/service-playbooks";
import { resolvePrimaryFromMessage } from "@/lib/concierge/service-intent";
import { classifyActionableServiceIntent } from "@/lib/concierge/actionable-intent";
import { classifyExistingRequestOperation, speechTextForNewWork } from "@/lib/concierge/existing-request-operation";
import { isLastMomentBookingWithdrawal, speechAfterSelfCorrection } from "@/lib/concierge/speech-act-safety";

export type FactConfidence = "EXPLICIT" | "HIGH_CONFIDENCE" | "UNCERTAIN";

export type PackedExtraction = {
  name?: string;
  location?: string;
  phone?: string;
  contactPreference?: string;
  propertyType?: string;
  units?: string;
  affectedUnits?: string;
  symptom?: string;
  duration?: string;
  activeLeak?: string;
  hazard?: string;
  building?: string;
  tower?: string;
  unit?: string;
  negated: string[];
  corrections: string[];
};

const WORD_NUM: Record<string, string> = {
  un: "1",
  uno: "1",
  una: "1",
  dos: "2",
  tres: "3",
  cuatro: "4",
  cinco: "5",
  seis: "6",
  siete: "7",
  ocho: "8",
  nueve: "9",
  diez: "10",
};

function fold(value: string) {
  return value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function negatedBefore(blob: string, index: number, window = 28) {
  const slice = blob.slice(Math.max(0, index - window), index);
  return /\b(no|nunca|sin|tampoco|ni siquiera)\b/.test(slice);
}

function normalizeNameMarkers(text: string) {
  return text.replace(/\bmi\s+n(?:ombre|nomnre|nomre|nombr|omnre|omre)\s+es\b/gi, "mi nombre es");
}

function trimNameAtBoundary(raw: string) {
  let name = raw.trim();
  const stop = name.match(
    /^(.+?)(?:\s*,|\s+(?:casa|apartamento|apto|ph|ll[aá]mame|llamame|en la|mi n[uú]mero|tel[eé]fono|whats?app|al)\b)/i,
  );
  if (stop?.[1]) name = stop[1].trim();
  // "Luz Probe telefono 6555…" — drop trailing contact tokens even without comma.
  name = name.replace(/\s+(?:tel[eé]fono|tel\.?|whats?app|n[uú]mero)\b.*$/i, "").trim();
  return name.slice(0, 80);
}

function extractName(text: string) {
  const corrected = speechAfterSelfCorrection(text);
  const normalized = normalizeNameMarkers(corrected);
  if (corrected !== (text || "") && isValidPersonName(normalized.trim())) {
    return trimNameAtBoundary(normalized);
  }
  const explicitPatterns = [
    /\bmi\s+nombre\s+es\s+([A-Za-zÁÉÍÓÚáéíóúñÑ][\wÁÉÍÓÚáéíóúñÑ]+(?:\s+[A-Za-zÁÉÍÓÚáéíóúñÑ][\wÁÉÍÓÚáéíóúñÑ]+){0,2})/i,
    /\ba\s+nombre\s+de\s+([A-Za-zÁÉÍÓÚáéíóúñÑ][\wÁÉÍÓÚáéíóúñÑ]+(?:\s+[A-Za-zÁÉÍÓÚáéíóúñÑ][\wÁÉÍÓÚáéíóúñÑ]+){0,2})/i,
    /\b(?:soy|me llamo)\s+([A-Za-zÁÉÍÓÚáéíóúñÑ][\wÁÉÍÓÚáéíóúñÑ]+(?:\s+[A-Za-zÁÉÍÓÚáéíóúñÑ][\wÁÉÍÓÚáéíóúñÑ]+){0,2})/i,
  ];
  for (const pattern of explicitPatterns) {
    const match = normalized.match(pattern);
    if (match?.[1]) {
      const candidate = trimNameAtBoundary(match[1]);
      if (isValidPersonName(candidate)) return candidate;
    }
  }
  const match =
    normalized.match(/^([A-Za-zÁÉÍÓÚáéíóúñÑ][\wÁÉÍÓÚáéíóúñÑ]+),?\s+(?:estoy|vivo|tengo)/i);
  if (match?.[1]) {
    const candidate = trimNameAtBoundary(match[1]);
    if (isValidPersonName(candidate)) return candidate;
  }
  // Trailing "… irving corro 67676767" in packed multi-fact messages
  const trailing = normalized.match(
    /(?:^|[\s,;])([A-Za-zÁÉÍÓÚáéíóúñÑ][\wÁÉÍÓÚáéíóúñÑ]+(?:\s+[A-Za-zÁÉÍÓÚáéíóúñÑ][\wÁÉÍÓÚáéíóúñÑ]+){0,2})\s+(\+?507[\s\-]?)?\d{7,8}\s*$/i,
  );
  if (trailing?.[1]) {
    const candidate = trimNameAtBoundary(trailing[1].trim());
    const bad =
      /^(mañana|hoy|viernes|lunes|martes|miércoles|miercoles|sabado|sábado|domingo|apartamento|unidad|pm|am|p\.?\s*m\.?|a\.?\s*m\.?|esquina|llamame|ll[aá]mame)$/i.test(
        candidate,
      ) ||
      /\b(pm|am|p\.?\s*m\.?|a\.?\s*m\.?|esquina|llamame|ll[aá]mame)\b/i.test(candidate);
    if (!bad && isValidPersonName(candidate)) return candidate;
    const cleaned = candidate
      .replace(/^(p\.?\s*m\.?|a\.?\s*m\.?|pm|am)\s+/i, "")
      .trim();
    if (cleaned.split(/\s+/).length >= 1 && cleaned.length >= 3 && isValidPersonName(cleaned)) {
      return cleaned.slice(0, 80);
    }
  }
  return "";
}

function extractHouseFacts(text: string): { unit?: string; reference?: string } {
  const casa = text.match(/\bcasa\s+(\d+[a-zA-Z]?)\b/i);
  const ref = text.match(/\ben\s+la\s+esquina\b/i);
  return {
    ...(casa ? { unit: casa[1].toUpperCase() } : {}),
    ...(ref ? { reference: "en la esquina" } : {}),
  };
}

/** Bare "Juan Alberto" when the bot just asked for the customer name.
 * lastAskedField disambiguates a *bare* reply; it is not an extraction filter. */
function extractBareNameReply(text: string, state: ConversationState) {
  const awaitingName =
    state.facts?.lastAskedField === "customer_name" ||
    state.facts?.lastAskedField === "name" ||
    /nombre|a nombre de qui[eé]n|c[oó]mo te llamas/i.test(state.facts?.lastBotQuestion || "");
  if (!awaitingName || state.name) return "";
  const trimmed = text.trim();
  if (!/^[A-Za-zÁÉÍÓÚáéíóúñÑ][\wÁÉÍÓÚáéíóúñÑ]*(?:\s+[A-Za-zÁÉÍÓÚáéíóúñÑ][\wÁÉÍÓÚáéíóúñÑ]*){0,3}$/.test(trimmed)) {
    return "";
  }
  if (looksLikePhoneAttempt(trimmed) || /^(si|sí|no|ok|hola|gracias|mañana|hoy)$/i.test(trimmed)) return "";
  return trimmed.slice(0, 80);
}

function titleCasePhrase(value: string) {
  return value
    .trim()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

const KNOWN_ZONES: Array<{ re: RegExp; label: string }> = [
  { re: /\bedison\s+park\b/i, label: "Edison Park" },
  { re: /\bpanam[aá]\s+centro\b/i, label: "Panamá Centro" },
  { re: /\bbella\s+vista\b/i, label: "Bella Vista" },
  { re: /\bbetania\b/i, label: "Betania" },
  { re: /\bsan\s+mi\s*guelito\b/i, label: "San Miguelito" },
  { re: /\bsan\s+miguelito\b/i, label: "San Miguelito" },
  { re: /\btocumen\b/i, label: "Tocumen" },
  { re: /\bjuan\s+d[ií]az\b/i, label: "Juan Díaz" },
  { re: /\bel\s+cangrejo\b/i, label: "El Cangrejo" },
  { re: /\bcosta\s+del\s+este\b/i, label: "Costa del Este" },
  { re: /\bpueblo\s+nuevo\b/i, label: "Pueblo Nuevo" },
  { re: /\bparque\s+lefevre\b/i, label: "Parque Lefevre" },
  { re: /\br[ií]o\s+abajo\b/i, label: "Río Abajo" },
  { re: /\bcalidonia\b/i, label: "Calidonia" },
  { re: /\blas\s+cumbres\b/i, label: "Las Cumbres" },
  { re: /\bsan\s+francisco\b/i, label: "San Francisco" },
  { re: /\bel\s+dorado\b/i, label: "El Dorado" },
  { re: /\bobarrio\b/i, label: "Obarrio" },
  { re: /\bpaitilla\b/i, label: "Paitilla" },
  { re: /\balbrook\b/i, label: "Albrook" },
  { re: /\bclayton\b/i, label: "Clayton" },
  { re: /\bchorrera\b/i, label: "Chorrera" },
  { re: /\barraij[aá]n\b/i, label: "Arraiján" },
];

const GREETING_WORD = /^(hola|buenas|buenos|hey|saludos|buen\s+d[ií]a)$/i;

function isGreetingLocationCandidate(candidate: string) {
  const trimmed = candidate.trim();
  return !trimmed || GREETING_WORD.test(trimmed);
}

const FIXTURE_OR_ROOM_RE =
  /\b(lavamanos|lava\s*manos|lavabo|lavatorio|fregador|fregadero|fregad\w*|tuber[ií]a|inodor\w*|ba[nñ]o|cocina|cuarto|habitaci[oó]n|sala|pasillo|techo|piso|closet|armario)\b/i;

/**
 * Room / fixture phrases describe where the problem is inside the property —
 * never a barrio/dirección. Compounds like "el lavamanos de la cocina" must fail.
 */
export function isProblemPlaceNotZone(candidate: string) {
  const raw = String(candidate || "").trim();
  if (!raw) return false;
  const c = fold(raw);
  // "debajo del lavamanos", "en la cocina", "en el baño"
  if (/\b(debajo|bajo|dentro|cerca|junto)\s+(del?|de\s+la|al)\s+/.test(c) && FIXTURE_OR_ROOM_RE.test(c)) {
    return true;
  }
  if (/^(en\s+)?(el\s+|la\s+|un\s+|una\s+)?(ba[nñ]o|cocina|cuarto|habitaci[oó]n|sala|pasillo|techo|piso)(\s+\w+){0,4}$/i.test(c)) {
    return true;
  }
  // Fixture dominates the phrase (with or without "de la cocina")
  if (/\b(lavamanos|lava\s*manos|lavabo|fregador|fregadero|tuber[ií]a)\b/i.test(c)) return true;
  // Bare room words / short room phrases
  if (
    /^(el\s+|la\s+|un\s+|una\s+)?(ba[nñ]o|ba[nñ]o\s+principal|cocina|cuarto|habitaci[oó]n|sala|pasillo|techo|piso)(\s+principal)?$/i.test(
      c,
    )
  ) {
    return true;
  }
  return false;
}

function isKnownGeographicZone(text: string) {
  const t = String(text || "");
  return KNOWN_ZONES.some((z) => z.re.test(t));
}

/** Strip unit/apto tails so "San Francisco apto 4" → zone-only when needed. */
function stripUnitSuffixFromLocation(candidate: string) {
  return candidate
    .replace(/\b(?:apto|apartamento|unidad|apt\.?)\s*[A-Za-z0-9\-]+\s*$/i, "")
    .replace(/[,\s]+$/g, "")
    .trim();
}

function extractLocation(text: string, state?: ConversationState) {
  const trimmed = text.trim();
  const blob = fold(trimmed);

  if (/panam[aá]\s+centro[,\s]+edison\s+park|edison\s+park[,\s]+panam[aá]\s+centro/i.test(trimmed)) {
    return "Panamá Centro, Edison Park";
  }

  const zonesFound: string[] = [];
  for (const zone of KNOWN_ZONES) {
    if (zone.re.test(trimmed)) zonesFound.push(zone.label);
  }
  if (zonesFound.length) return zonesFound.join(", ");

  const betterIn = trimmed.match(/\bmejor\s+en\s+([^\n,.;]{3,80})/i);
  if (betterIn?.[1]) return titleCasePhrase(betterIn[1].trim());

  // Prefer explicit residence phrasing; bare "en …" often captures fixture/room.
  const residence = trimmed.match(
    /\b(?:estoy en|vivo en|vivo por|me encuentro en|ubicad[oa] en|es en)\s+([^\n,.;]{3,80})/i,
  );
  if (residence?.[1]) {
    const candidate = stripUnitSuffixFromLocation(residence[1].trim());
    if (
      candidate &&
      !looksLikeScheduleLocationCandidate(candidate) &&
      !isGreetingLocationCandidate(candidate) &&
      !isProblemPlaceNotZone(candidate)
    ) {
      return titleCasePhrase(candidate);
    }
  }

  // Bare "en X" only when X is a known zone (never rooms/fixtures).
  const bareEn = trimmed.match(/\ben\s+([^\n,.;]{3,60})/i);
  if (bareEn?.[1]) {
    const candidate = stripUnitSuffixFromLocation(bareEn[1].trim());
    if (
      candidate &&
      isKnownGeographicZone(candidate) &&
      !looksLikeScheduleLocationCandidate(candidate) &&
      !isProblemPlaceNotZone(candidate)
    ) {
      return titleCasePhrase(candidate);
    }
  }

  const leading = trimmed.match(
    /^\s*([A-Za-zÁÉÍÓÚáéíóúñÑ][\wÁÉÍÓÚáéíóúñÑ]+(?:\s+[A-Za-zÁÉÍÓÚáéíóúñÑ][\wÁÉÍÓÚáéíóúñÑ]+){0,3})\s*,\s*(?:ph|edificio|apartamento|apto)\b/i,
  );
  if (leading?.[1] && !isGreetingLocationCandidate(leading[1])) return titleCasePhrase(leading[1]);

  // Never treat ops/contact questions or name/phone intros as a location bare-reply.
  if (
    /\b(cu[aá]l\s+es|qu[eé]\s+es|c[oó]mo|cu[aá]nto|whats?app|tel[eé]fono|n[uú]mero\s+de\s+homestead|a\s+d[oó]nde\s+llamo|me\s+llamo|mi\s+nombre\s+es|mi\s+n[uú]mero|perd[oó]n\s+mi\s+n[uú]mero)\b/i.test(
      trimmed,
    )
  ) {
    return "";
  }

  const awaitingLocation =
    state?.facts?.lastAskedField === "location" ||
    /zona|ubicaci[oó]n|d[oó]nde ser[ií]a/i.test(state?.facts?.lastBotQuestion || "");
  if (
    awaitingLocation &&
    trimmed.length >= 3 &&
    trimmed.length <= 80 &&
    trimmed.split(/\s+/).length <= 4 &&
    !detectServices(trimmed).length &&
    !looksLikePhoneAttempt(trimmed) &&
    !/^\d+$/.test(trimmed) &&
    !/^(si|sí|no|ok|hola|gracias)$/i.test(trimmed) &&
    !/[¿?]/i.test(trimmed) &&
    !isProblemPlaceNotZone(trimmed)
  ) {
    return titleCasePhrase(trimmed);
  }

  return "";
}

function extractBareQuantityReply(text: string, state: ConversationState) {
  const awaiting =
    state.facts?.lastAskedField === "units" ||
    /cu[aá]ntos aires|cu[aá]ntos equipos|cu[aá]ntas unidades/i.test(state.facts?.lastBotQuestion || "");
  if (!awaiting) return "";
  const trimmed = text.trim();
  if (/^\d{1,2}$/.test(trimmed)) return trimmed;
  const word = fold(trimmed).match(/^(un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)$/);
  if (word) return WORD_NUM[word[1]] || "";
  return "";
}

/** Bare "3A" / "3 a" when bot asked for apartment/unit, or explicit correction. */
function extractBareUnitReply(text: string, state: ConversationState) {
  const awaiting =
    state.facts?.lastAskedField === "unit" ||
    /apartamento|unidad|n[uú]mero de apartamento|qu[eé] apartamento/i.test(state.facts?.lastBotQuestion || "");
  // Phone corrections / price questions / bare phone digits must not become unit codes.
  if (
    (/\b(n[uú]mero|tel[eé]fono|whats?app)\b/i.test(text) && !/\b(apartamento|apto|unidad)\b/i.test(text)) ||
    /\b(cu[aá]nto\s+cuesta|precio|tarifa|cotiz)\b/i.test(text) ||
    looksLikePhoneAttempt(text)
  ) {
    return "";
  }
  const correcting =
    /\b(perd[oó]n|disculp|mejor dicho|en realidad)\b/i.test(text) &&
    /\b(apartamento|apto|unidad)\b/i.test(text);
  if (!awaiting && !correcting) return "";
  const trimmed = text.trim().replace(/\s+/g, "");
  // Reject national phone-length digit strings (7–8) as apartment codes.
  if (/^\d{7,}$/.test(trimmed)) return "";
  if (/^(\d+[a-zA-Z]|[a-zA-Z]\d+|\d{1,4})$/i.test(trimmed)) return trimmed.toUpperCase();
  const embedded = text.match(/\b(?:apto|apartamento|unidad|apt\.?)\s*(?:es\s+)?(\d+\s*[a-zA-Z]?|[a-zA-Z]\s*\d+)\b/i);
  if (embedded?.[1] && (awaiting || correcting)) return embedded[1].replace(/\s+/g, "").toUpperCase();
  return "";
}

function extractUnits(text: string) {
  const blob = fold(text);
  const digit = blob.match(/\b(\d+)\s+(?:aires?|equipos?|splits?|minisplits?)\b/);
  if (digit) return digit[1];
  const word = blob.match(
    /\b(un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\s+(?:aires?|equipos?|splits?|minisplits?)\b/,
  );
  if (word) return WORD_NUM[word[1]] || "";
  const tengo = blob.match(/\btengo\s+(dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|\d+)\b/);
  if (tengo && /\b(aire|equipo|split|minisplit|ac)\b/.test(blob)) {
    return WORD_NUM[tengo[1]] || tengo[1];
  }
  const de = blob.match(/\b(?:mantenimiento\s+)?(?:de|para)\s+(dos|tres|cuatro|cinco|\d+)\s+(?:aires?|equipos?)\b/);
  if (de) return WORD_NUM[de[1]] || de[1];
  return "";
}

function extractAffectedUnits(text: string): string {
  const blob = fold(text);
  if (/\b(?:es\s+)?uno\s+solo\b|\bsolo\s+uno\b|\bun[oa]?\s+(?:est[aá]|falla|mal)\b/.test(blob)) return "1";
  if (/\b(?:solo|solamente)\s+(\d+)\b/.test(blob)) {
    const m = blob.match(/\b(?:solo|solamente)\s+(\d+)\b/);
    return m?.[1] || "";
  }
  return "";
}

function extractDuration(text: string) {
  const blob = fold(text);
  if (/anoche|ayer\s+en\s+la\s+noche|ayer\s+por\s+la\s+noche/.test(blob)) {
    return "empezó ayer en la noche";
  }
  if (/desde ayer/.test(blob)) return "desde ayer";
  if (/desde hace|hace\s+\d+\s+d[ií]as?/.test(blob)) {
    const match = text.match(/(?:desde\s+)?hace\s+(\d+\s+d[ií]as?)/i);
    return match?.[1]?.trim() || "hace varios días";
  }
  if (/empez[oó]\s+ayer/.test(blob)) return "desde ayer";
  if (/\bayer\b/.test(blob) && /fuga|gote|agua|empez/.test(blob)) return "desde ayer";
  return "";
}

function extractContactPreference(text: string) {
  if (parseClock(text)) return "";
  const blob = fold(text);
  if (/despues de las\s+\d{1,2}/.test(blob) || /después de las\s+\d{1,2}/i.test(text)) {
    const match = text.match(/despu[eé]s de las\s+(\d{1,2}(?::\d{2})?)/i);
    return match ? `después de las ${match[1]}` : "después de las 17:00";
  }
  if (/\ben la tarde\b/.test(blob)) return "en la tarde";
  if (/\ben la ma[nñ]ana\b/.test(blob) && !/\b(?:a\s+las|tipo|como)\s+\d/.test(blob)) return "en la mañana";
  if (/\bll[aá]mame\b/.test(blob) && /tarde|ma[nñ]ana|noche/.test(blob)) {
    const match = text.match(/ll[aá]mame\s+(?:en\s+)?(la tarde|la ma[nñ]ana|despu[eé]s de las \d{1,2}(?::\d{2})?)/i);
    return match?.[1]?.trim() || "preferencia de contacto indicada";
  }
  return "";
}

function extractSymptoms(text: string): { symptom: string; negated: string[] } {
  const blob = fold(text);
  const negated: string[] = [];
  const rules: Array<{ key: string; re: RegExp; label: string }> = [
    { key: "waterLeak", re: /bota(?:ndo)?\s+agua|gotea|goteo|fuga de agua|ca[eé]\s+agua/, label: "agua / goteo" },
    { key: "notCooling", re: /no\s+enfr[ií]a|no\s+enfria|no\s+enfria nada/, label: "no enfría" },
    { key: "notStarting", re: /no\s+enciende/, label: "no enciende" },
    { key: "noise", re: /ruido|ruidos/, label: "ruido" },
    { key: "smell", re: /olor/, label: "olor" },
  ];
  const parts: string[] = [];
  for (const rule of rules) {
    const match = rule.re.exec(blob);
    if (!match) continue;
    if (negatedBefore(blob, match.index)) {
      negated.push(rule.key);
      continue;
    }
    parts.push(rule.label);
  }
  if (/simplemente\s+no\s+enfr/.test(blob) && !parts.includes("no enfría")) parts.push("no enfría");
  return { symptom: parts.join(", "), negated };
}

function extractPlumbing(text: string): { activeLeak?: string } {
  const blob = fold(text);
  if (/empeor|se pone peor|cada vez peor/.test(blob) && /fuga|agua|gote/.test(blob)) {
    return { activeLeak: "empeorando" };
  }
  if (/sigue\s+sal(iendo|e)|fuga\s+activa|bastante\s+agua|mucha\s+agua/.test(blob)) {
    return { activeLeak: "sí, activa" };
  }
  if (/debajo del fregad|fregador|fregao|lavamanos|tub(er[ií]a)?\s+rot/.test(blob)) {
    return { activeLeak: "reportada" };
  }
  return {};
}

function extractElectrical(text: string): { hazard?: string } {
  const blob = fold(text);
  if (/chispa|olor a quemado|humo|electroc/.test(blob)) return { hazard: "riesgo eléctrico" };
  if (/tomacorriente|toma corriente|interruptor|se fue la luz|se fue la lus/.test(blob)) {
    return { hazard: blob.includes("chispa") || blob.includes("quemado") ? "riesgo eléctrico" : "" };
  }
  return {};
}

function extractPropertyType(text: string) {
  if (/\bph\b/i.test(text)) return "ph";
  if (/\bapartamento|apto\b/i.test(text)) return "apartment";
  if (/\bcasa\b/i.test(text)) return "house";
  if (/\boficina\b/i.test(text)) return "office";
  if (/\blocal\b/i.test(text)) return "commerce";
  return "";
}

function extractBuildingFacts(text: string): {
  building?: string;
  tower?: string;
  unit?: string;
  addressText?: string;
  inferredUnitCandidate?: string;
} {
  const phTrailing = text.match(/\bph\s+([A-Za-zÁÉÍÓÚáéíóúñÑ][\wÁÉÍÓÚáéíóúñÑ\s]{1,40}?)\s+(\d{2,5})\b/i);
  if (phTrailing && !/\b(?:apto|apartamento|unidad|apt\.?)\b/i.test(text)) {
    const building = phTrailing[1].trim();
    return {
      building,
      addressText: `PH ${building} ${phTrailing[2]}`,
      inferredUnitCandidate: phTrailing[2],
    };
  }
  const elBuilding = text.match(/\ben\s+el\s+([A-Za-zÁÉÍÓÚáéíóúñÑ][\wÁÉÍÓÚáéíóúñÑ\s]{1,30}?)\s+(\d+[a-zA-Z]?)\b/i);
  if (elBuilding) {
    return {
      building: elBuilding[1].trim(),
      unit: elBuilding[2].replace(/\s+/g, "").toUpperCase(),
    };
  }
  const building =
    text.match(/\b(?:ph|edificio|residencial)\s+([A-Za-z0-9ÁÉÍÓÚáéíóúñÑ][\wÁÉÍÓÚáéíóúñÑ\s]{0,40}?)(?:\s*,|\s*$|\s+(?:apto|apartamento|unidad))/i)?.[1]?.trim() ||
    text.match(/\ben\s+(?:el\s+)?ph\s+([A-Za-z0-9ÁÉÍÓÚáéíóúñÑ][\wÁÉÍÓÚáéíóúñÑ\s]{0,40})/i)?.[1]?.trim() ||
    "";
  const tower = text.match(/\btorre\s+([A-Za-z0-9ÁÉÍÓÚáéíóúñÑ]+)/i)?.[1] || "";
  const unit =
    text.match(/\b(?:apto|apartamento|unidad|apt\.?)\s*(?:es\s+)?(\d+)\s*([A-Za-z])\b/i)?.slice(1)?.join("") ||
    text.match(/\b(?:apto|apartamento|unidad|apt\.?)\s*(?:es\s+)?([A-Za-z0-9\-]+)/i)?.[1] ||
    text.match(/\bapartamento\s+(?:es\s+)?([A-Za-z0-9\-]+)/i)?.[1] ||
    "";
  const normalizedUnit = unit ? unit.replace(/\s+/g, "").toUpperCase() : "";
  return {
    ...(building ? { building } : {}),
    ...(tower ? { tower: tower.trim() } : {}),
    ...(normalizedUnit ? { unit: normalizedUnit } : {}),
  };
}

function extractSplitType(text: string) {
  if (/\bsplit\b/i.test(text)) return "split";
  return "";
}

export function extractPackedMessage(text: string): PackedExtraction {
  const { symptom, negated } = extractSymptoms(text);
  const plumbing = extractPlumbing(text);
  const electrical = extractElectrical(text);
  const correction = applyLocationCorrection(text, "");
  const corrections = correction ? [correction] : [];
  const buildingFacts = extractBuildingFacts(text);
  const houseFacts = extractHouseFacts(text);
  return {
    name: extractName(text),
    location: extractLocation(text) || correction,
    phone: extractEmbeddedPhone(text),
    contactPreference: extractContactPreference(text),
    propertyType: extractPropertyType(text),
    units: extractUnits(text),
    affectedUnits: extractAffectedUnits(text),
    symptom,
    duration: extractDuration(text),
    activeLeak: plumbing.activeLeak,
    hazard: electrical.hazard,
    ...buildingFacts,
    ...houseFacts,
    negated,
    corrections,
    ...(extractSplitType(text) ? { units: extractUnits(text) || "1" } : {}),
  };
}

function setConfidence(
  current: Record<string, FactConfidence>,
  key: string,
  level: FactConfidence,
): Record<string, FactConfidence> {
  return { ...current, [key]: level };
}

export function applyPackedExtraction(state: ConversationState, text: string): ConversationState {
  // Inspect the whole message for every relevant fact. Pending question never
  // restricts extractors to a single field — lastAskedField only helps bare replies.
  const packed = extractPackedMessage(text);
  const explicitCorrection = detectExplicitCorrection(text);
  let next: ConversationState = mergeConfirmedFacts(state, {}, { explicitCorrection });

  const rawLoc = packed.location || extractLocation(text, state);
  const locCandidate =
    rawLoc &&
    !looksLikeScheduleLocationCandidate(rawLoc) &&
    !isScheduleOrTimeOnlyMessage(text) &&
    !isProblemPlaceNotZone(rawLoc)
      ? rawLoc
      : "";
  const priorLocation = String(state.location || state.facts?.location || "").trim();
  const hasConfirmedLocation = Boolean(priorLocation);
  const priorWasProblemPlace = isProblemPlaceNotZone(priorLocation);
  const looksLikeQuestion =
    /[¿?]/.test(text) ||
    /\b(cu[aá]l\s+es|qu[eé]\s+es|c[oó]mo\s+(los|le|me)|cu[aá]nto|a\s+d[oó]nde)\b/i.test(text);
  const phoneOrNameCorrection =
    /\b(n[uú]mero|tel[eé]fono|whats?app|me\s+llamo|mi\s+nombre)\b/i.test(text) &&
    /\b(perd[oó]n|disculp|correcto|equivoqu|mejor dicho)\b/i.test(text);
  // Real barrio may replace a fixture wrongly stored as location (integrity repair).
  const shouldUpdateLocation =
    Boolean(locCandidate) &&
    !isScheduleOrTimeOnlyMessage(text) &&
    !looksLikeQuestion &&
    !phoneOrNameCorrection &&
    (!hasConfirmedLocation ||
      isLocationExplicitCorrection(text) ||
      (priorWasProblemPlace && (isKnownGeographicZone(locCandidate) || Boolean(locCandidate))));

  if (shouldUpdateLocation && locCandidate) {
    let location = applyLocationCorrection(text, locCandidate);
    location = stripUnitSuffixFromLocation(location).replace(/^en\s+/i, "").trim();
    if (!looksLikeScheduleLocationCandidate(location) && !isProblemPlaceNotZone(location)) {
      next = mergeConfirmedFacts(next, {
        location,
        facts: { ...(next.facts || {}), location },
      });
      next.factConfidence = setConfidence(next.factConfidence || {}, "location", "EXPLICIT");
    }
  }

  // Route fixture/room phrasing into problemLocation — never into geographic location.
  if (isProblemPlaceNotZone(text) || FIXTURE_OR_ROOM_RE.test(text)) {
    const roomHint = text.match(
      /\b((?:debajo|bajo)\s+del?\s+)?(lavamanos|fregador|fregadero|ba[nñ]o|cocina)(?:\s+de\s+la\s+cocina)?\b/i,
    );
    if (roomHint && !next.facts?.problemLocation) {
      next.facts = {
        ...(next.facts || {}),
        problemLocation: roomHint[0].toLowerCase(),
      };
    }
  }

  if (packed.name) {
    next = mergeConfirmedFacts(next, { name: packed.name });
    next.factConfidence = setConfidence(next.factConfidence || {}, "name", "EXPLICIT");
  } else {
    const bare = extractBareNameReply(text, state);
    if (bare) {
      next = mergeConfirmedFacts(next, { name: bare });
      next.factConfidence = setConfidence(next.factConfidence || {}, "name", "EXPLICIT");
    }
  }
  if (packed.corrections.length) {
    next.corrections = [...new Set([...(next.corrections || []), ...packed.corrections])];
  }
  if (packed.phone) {
    const phone = classifyPhone(packed.phone);
    if (phone.status === "VALID") {
      next.phone = phone.e164 || phone.display;
      next.contactStatus = "VALID";
      next.factConfidence = setConfidence(next.factConfidence || {}, "phone", "EXPLICIT");
    } else if (phone.status === "INCOMPLETE") {
      next.contactStatus = "INCOMPLETE";
    }
  }
  if (packed.contactPreference) {
    next.facts.contactPreference = packed.contactPreference;
    next.factConfidence = setConfidence(next.factConfidence || {}, "contactPreference", "EXPLICIT");
  }
  if (packed.propertyType) {
    next.propertyType = packed.propertyType;
    next.facts.propertyType = packed.propertyType;
  }
  if (/^\s*mejor no[\s!.?]*$/i.test(text.trim()) || /\bmejor no[,.]?\s*(gracias)?[\s!.?]*$/i.test(text.trim())) {
    if (next.primaryService || next.service) {
      next.facts = { ...(next.facts || {}), abandonedService: next.primaryService || next.service };
      next.primaryService = "";
      next.service = "";
      next.detectedServices = [];
      next.activeLeadId = "";
      next.offeredSlots = [];
      next.awaitingSlotSelection = false;
      next.bookingIntent = false;
    }
  }
  if (packed.building) {
    next.facts = { ...(next.facts || {}), building: packed.building, ph: packed.building };
    next.factConfidence = setConfidence(next.factConfidence || {}, "building", "EXPLICIT");
    if (!next.propertyType) {
      next.propertyType = "ph";
      next.facts.propertyType = "ph";
    }
  }
  if ((packed as { addressText?: string }).addressText) {
    next.facts.addressText = (packed as { addressText?: string }).addressText || "";
  }
  if ((packed as { inferredUnitCandidate?: string }).inferredUnitCandidate) {
    next.facts.inferredUnitCandidate = (packed as { inferredUnitCandidate?: string }).inferredUnitCandidate || "";
  }
  if (packed.tower) {
    next.facts.tower = packed.tower;
    next.factConfidence = setConfidence(next.factConfidence || {}, "tower", "EXPLICIT");
  }
  if ((packed as { reference?: string }).reference) {
    next.facts.reference = (packed as { reference?: string }).reference || "";
    next.factConfidence = setConfidence(next.factConfidence || {}, "reference", "EXPLICIT");
  }
  const bareUnit = extractBareUnitReply(text, state);
  const unitCandidate = bareUnit || packed.unit || (packed as { unit?: string }).unit || "";
  const safeUnit = sanitizeInferredUnit(text, unitCandidate, packed.building || next.facts?.building || "");
  if (safeUnit) {
    next.facts.unit = safeUnit;
    next.facts.apartment = safeUnit;
    next.factConfidence = setConfidence(next.factConfidence || {}, "unit", "EXPLICIT");
  }
  // If PH/unit known but zone empty, recover leading district from the same message
  if (!next.location && (packed.building || packed.unit)) {
    const leading = text.match(
      /^\s*([A-ZÁÉÍÓÚÑ][\wÁÉÍÓÚáéíóúñÑ]+(?:\s+[A-ZÁÉÍÓÚÑ][\wÁÉÍÓÚáéíóúñÑ]+){0,3})\s*,/i,
    );
    if (leading?.[1] && !/\bph\b|apartamento|apto/i.test(leading[1])) {
      next.location = leading[1].trim();
      next.facts.location = next.location;
      next.factConfidence = setConfidence(next.factConfidence || {}, "location", "HIGH_CONFIDENCE");
    }
  }
  const bareQty = extractBareQuantityReply(text, state);
  const unitsVal = bareQty || packed.units;
  if (unitsVal) {
    next.facts.units = unitsVal;
    next.factConfidence = setConfidence(next.factConfidence || {}, "units", "EXPLICIT");
  }
  if (packed.affectedUnits) {
    next.facts.affectedUnits = packed.affectedUnits;
    next.factConfidence = setConfidence(next.factConfidence || {}, "affectedUnits", "EXPLICIT");
  }
  if (packed.symptom && !packed.negated.includes("notCooling") && !packed.negated.includes("waterLeak")) {
    next.facts.symptom = packed.symptom;
    next.factConfidence = setConfidence(next.factConfidence || {}, "symptom", "HIGH_CONFIDENCE");
  } else if (packed.symptom) {
    const parts = packed.symptom.split(", ").filter((part) => {
      if (part.includes("enfría") && packed.negated.includes("notCooling")) return false;
      if (part.includes("agua") && packed.negated.includes("waterLeak")) return false;
      return true;
    });
    if (parts.length) {
      next.facts.symptom = parts.join(", ");
      next.factConfidence = setConfidence(next.factConfidence || {}, "symptom", "HIGH_CONFIDENCE");
    }
  }
  if (packed.duration) {
    next.facts.duration = packed.duration;
    next.factConfidence = setConfidence(next.factConfidence || {}, "duration", "EXPLICIT");
  }
  if (packed.activeLeak) {
    next.facts.activeLeak = packed.activeLeak;
    next.factConfidence = setConfidence(next.factConfidence || {}, "activeLeak", "HIGH_CONFIDENCE");
  }
  if (packed.hazard) {
    next.facts.hazard = packed.hazard;
    next.factConfidence = setConfidence(next.factConfidence || {}, "hazard", "HIGH_CONFIDENCE");
  }
  if (/\bsplit\b/i.test(text)) {
    next.facts.unitType = "split";
  }

  const intent = classifyActionableServiceIntent(text, next);
  const existingOp = classifyExistingRequestOperation(text);
  const newWorkText = speechTextForNewWork(text);
  const detected = existingOp.hasExplicitNewRequestOperator
    ? newWorkText
      ? detectServices(newWorkText)
      : []
    : detectServices(text);
  next.detectedServices = mergeDetectedServices(next.detectedServices || [], detected);
  const previousPrimary = next.primaryService || next.service || "";
  // Once an HS folio is active, do not silently retarget its trade from memory/packed text.
  // Second-service / explicit new-request flows use dedicated tools, not silent overwrite.
  const serviceLockedByActiveRequest = Boolean(next.activeLeadId && !next.activeLeadId.startsWith("DRY-"));
  if (
    !serviceLockedByActiveRequest &&
    !intent.informationalOnly &&
    !existingOp.blocksRequestCreation &&
    newWorkText
  ) {
    const chosen = choosePrimary(next.detectedServices, previousPrimary, newWorkText);
    // Never wipe an established service when this turn has no new trade signal.
    if (chosen) {
      next.primaryService = chosen;
      next.service = chosen;
      if (previousPrimary && chosen !== previousPrimary) {
        next.facts = {
          ...(next.facts || {}),
          serviceRefinedFrom: previousPrimary,
          serviceRefinedTo: chosen,
        };
      }
    }
  } else if (intent.informationalOnly) {
    next.facts = { ...(next.facts || {}), catalogInquiry: "1" };
  }
  next.secondaryServices = (next.detectedServices || []).filter((id) => id !== (next.primaryService || next.service));

  const playbook = getPlaybook(next.primaryService || next.service);
  next.bookingStrategy = playbook.bookingStrategy;
  if (!intent.informationalOnly && !existingOp.blocksRequestCreation && newWorkText && (detectUnknownOpportunity(newWorkText) || next.primaryService === "other")) {
    next.needsReview = true;
  }

  const urgency = detectUrgency(text, playbook);
  if (urgency !== "normal" || !next.urgency) next.urgency = urgency;
  if (/agend|cita|visita|disponib|pueden\s+venir|estoy disponible|me funciona/i.test(text) && !intent.informationalOnly && !existingOp.blocksRequestCreation && !isLastMomentBookingWithdrawal(text)) {
    next.bookingIntent = true;
  }

  const contactDump =
    /\b(soy|me llamo|mi nombre es|tel[eé]fono|mi n[uú]mero|whats?app)\b/i.test(text) &&
    !/\b(fuga|gote|plomer|el[eé]ctric|aire|pintur|cerradur|tapad|no enfr|lavamanos|fregad)\b/i.test(text);
  if (
    !contactDump &&
    (intent.createServiceRequest || intent.actionability === "POSSIBLE") &&
    !existingOp.blocksRequestCreation &&
    text.trim().length > 8 &&
    !/^te envi[eé] una foto/i.test(text)
  ) {
    const intentFromMessage = resolvePrimaryFromMessage(speechTextForNewWork(text) || text);
    if (!next.problem && intent.createServiceRequest && (intentFromMessage || true)) {
      next.problem = text.trim().slice(0, 500);
    } else if (!next.problem && intent.actionability === "POSSIBLE") {
      next.problem = text.trim().slice(0, 500);
    }
    // If we already have a problem, keep it — do not replace with a later contact dump.
  }
  if (next.facts.symptom && !next.facts.need) next.facts.need = next.facts.symptom;

  for (const key of packed.negated) {
    if (key === "waterLeak") delete next.facts.waterLeak;
    if (key === "notCooling" && next.facts.symptom === "no enfría") delete next.facts.symptom;
  }

  return next;
}
