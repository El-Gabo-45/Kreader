/**
 * Utilidades puras para diccionarios: normalización de consultas, formatos
 * admitidos y ranking de coincidencias. Sin DOM ni almacenamiento.
 */

import { t } from "../../shared/i18n/index.js";

export const DICTIONARY_FORMATS = ["yomitan", "stardict", "json", "csv", "tsv", "text"];

export const DICTIONARY_FORMAT_LABELS = {
  yomitan: "Yomitan",
  stardict: "StarDict",
  json: "JSON",
  csv: "CSV",
  tsv: "TSV",
  text: "Texto",
};

export const DICTIONARY_FILE_ACCEPT =
  ".zip,.json,.csv,.tsv,.txt,.ifo,.idx,.dict,.dict.dz,application/zip,application/json,text/csv,text/plain";

const MAX_QUERY_LENGTH = 200;
const EDGE_PUNCTUATION =
  /^[\s"'`“”‘’«»()[\]{}<>.,;:!?¿¡…·•*_\-–—。「」『』、。！？]+|[\s"'`“”‘’«»()[\]{}<>.,;:!?¿¡…·•*_\-–—。「」『』、。！？]+$/gu;

export function getFormatLabel(format) {
  const key = String(format || "").toLowerCase();
  if (key === "text") return t("dictionary.formatText");
  return DICTIONARY_FORMAT_LABELS[key] || t("dictionary.defaultTitle");
}

export function normalizeWhitespace(value) {
  return String(value ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Limpia el texto seleccionado o escrito por el usuario para consultarlo:
 * recorta espacios, normaliza comillas/espacios y quita puntuación en los
 * extremos sin alterar el interior de la palabra o frase.
 */
export function cleanLookupQuery(value) {
  let text = String(value ?? "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim();
  text = text.replace(EDGE_PUNCTUATION, "").trim();
  if (text.length > MAX_QUERY_LENGTH) text = text.slice(0, MAX_QUERY_LENGTH).trim();
  return text;
}

export function normalizeLookupKey(value) {
  return cleanLookupQuery(value).normalize("NFC").toLocaleLowerCase();
}

export function stripDiacritics(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function createLookupQuery(raw) {
  const rawText = String(raw ?? "").trim();
  const cleaned = cleanLookupQuery(rawText);
  const exact = cleaned.normalize("NFC").toLocaleLowerCase();
  const folded = stripDiacritics(exact);
  return {
    raw: rawText,
    cleaned,
    exact,
    folded,
    tokens: buildFallbackTokens(cleaned),
  };
}

export function buildFallbackTokens(cleaned) {
  const tokens = String(cleaned || "")
    .split(/\s+/)
    .map((token) => cleanLookupQuery(token))
    .filter((token) => token.length >= 2);
  const unique = [];
  const seen = new Set();
  for (const token of tokens) {
    const key = token.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(token);
  }
  if (unique.length < 2) return [];
  return unique.sort((a, b) => b.length - a.length);
}

const SIMPLE_SEARCH_KEY = /^[a-z0-9]+(?:[ '-][a-z0-9]+)*$/;
const TITLE_SEARCH_KEY = /^[A-Za-z0-9]+(?:[ '-][A-Za-z0-9]+)*$/;
const LOOKUP_WHITESPACE_EDGE = /\s{2,}|^\s|\s$/;
const EDGE_PUNCTUATION_CHAR = /^[\s"'`“”‘’«»()[\]{}<>.,;:!?¿¡…·•*_\-–—。「」『』、。！？]$/u;
const EMPTY_SEARCH_KEY = { key: "", folded: "" };

function getLookupKeyPair(value) {
  if (value == null || value === "") return EMPTY_SEARCH_KEY;
  const raw = String(value);
  if (SIMPLE_SEARCH_KEY.test(raw)) return { key: raw, folded: raw };
  if (TITLE_SEARCH_KEY.test(raw)) {
    const key = raw.toLowerCase();
    return { key, folded: key };
  }
  let text = raw.normalize("NFKC");
  if (LOOKUP_WHITESPACE_EDGE.test(text)) {
    text = text.replace(/\s+/g, " ").trim();
  }
  if (EDGE_PUNCTUATION_CHAR.test(text[0]) || EDGE_PUNCTUATION_CHAR.test(text[text.length - 1])) {
    text = text.replace(EDGE_PUNCTUATION, "").trim();
  }
  const key = text.toLowerCase();
  return { key, folded: stripDiacritics(key) };
}

export function buildEntrySearchKeys(entry) {
  const rawTerm = entry?.term;
  const rawReading = entry?.reading;
  const termPair = getLookupKeyPair(rawTerm);
  const readingPair =
    rawReading && rawReading !== rawTerm ? getLookupKeyPair(rawReading) : termPair;
  return {
    term: termPair.key,
    reading: rawReading ? readingPair.key : "",
    foldTerm: termPair.folded,
    foldReading: rawReading ? readingPair.folded : "",
  };
}

/**
 * Devuelve una prioridad numérica menor = más relevante, o null si no hay
 * coincidencia. Busca en el término y en la lectura (Yomitan).
 */
export function rankEntryKeys(keys, query) {
  const { exact, folded } = query || {};
  if (!exact || !keys) return null;
  const { term = "", reading = "", foldTerm = "", foldReading = "" } = keys;

  if (term === exact || reading === exact) return term === exact ? 0 : 0.4;
  if (foldTerm === folded || foldReading === folded) return foldTerm === folded ? 1 : 1.4;
  if (term.startsWith(exact) || reading.startsWith(exact)) return 2;
  if (foldTerm.startsWith(folded) || foldReading.startsWith(folded)) return 2.5;
  if (term.includes(exact) || reading.includes(exact)) return 3;
  if (foldTerm.includes(folded) || foldReading.includes(folded)) return 3.5;
  return null;
}

export function rankEntryMatch(entry, rawQuery) {
  const query = typeof rawQuery === "string" ? createLookupQuery(rawQuery) : rawQuery;
  return rankEntryKeys(buildEntrySearchKeys(entry), query);
}

export function sortDictionaryMetas(metas) {
  return [...(Array.isArray(metas) ? metas : [])].sort((a, b) => {
    const byRecent = (Number(b.importedAt) || 0) - (Number(a.importedAt) || 0);
    if (byRecent) return byRecent;
    return String(a.title || "").localeCompare(String(b.title || ""), "es", {
      sensitivity: "base",
    });
  });
}

export function createDictionaryId() {
  const cryptoApi = typeof globalThis !== "undefined" ? globalThis.crypto : null;
  if (typeof cryptoApi?.randomUUID === "function") {
    return `dict-${cryptoApi.randomUUID()}`;
  }
  const stamp = Date.now().toString(36);
  const random = Math.random().toString(36).slice(2, 10);
  return `dict-${stamp}-${random}`;
}

export function sanitizeDictionaryTitle(value, fallback = null) {
  const resolvedFallback = fallback ?? t("dictionary.defaultTitle");
  const title = String(value ?? "")
    .replace(/[\p{Cc}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return title || resolvedFallback;
}

export function getFileBaseName(fileName) {
  return String(fileName || "")
    .replaceAll("\\", "/")
    .split("/")
    .pop()
    .replace(/\.[^.]+$/i, "");
}

export function getFileExtension(fileName) {
  const base = String(fileName || "")
    .replaceAll("\\", "/")
    .split("/")
    .pop();
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return "";
  if (base.toLowerCase().endsWith(".dict.dz")) return "dict.dz";
  return base.slice(dot + 1).toLowerCase();
}
