/**
 * Fábrica y utilidades compartidas para convertir filas/objetos de diccionario
 * en entradas normalizadas.
 */

import { normalizeDefinitionList } from "./definitionNormalizer.js";

const decoder = new TextDecoder("utf-8");

export function decodeText(bytes) {
  const text = decoder.decode(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  return text.replace(/^\uFEFF/, "");
}

export function firstNonEmptyString(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

export function toStringList(value) {
  if (value == null) return [];
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === "string" ? item.trim() : String(item ?? "").trim()))
      .filter(Boolean);
  }
  if (typeof value === "string") {
    return value
      .split(/[,;]/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

export function normalizeScore(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

export function makeEntry({
  term,
  reading = "",
  definitions = [],
  tags = [],
  definitionTags = [],
  rules = [],
  score = 0,
  sequence = 0,
  frequency = "",
  pitch = "",
  ipa = "",
}) {
  const cleanTerm = String(term ?? "").trim();
  if (!cleanTerm) return null;
  const cleanDefinitions = normalizeDefinitionList(definitions);
  if (cleanDefinitions.length === 0) return null;
  return {
    term: cleanTerm,
    reading: String(reading ?? "").trim() || cleanTerm,
    definitions: cleanDefinitions,
    tags: Array.isArray(tags) ? tags : [],
    definitionTags: Array.isArray(definitionTags) ? definitionTags : [],
    rules: Array.isArray(rules) ? rules : [],
    score: normalizeScore(score),
    sequence: Number.isFinite(Number(sequence)) ? Number(sequence) : 0,
    frequency: String(frequency ?? ""),
    pitch: String(pitch ?? ""),
    ipa: String(ipa ?? ""),
  };
}

export function looksLikeYomitanBank(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return false;
  const sample = rows.filter(Array.isArray).slice(0, 20);
  if (sample.length === 0) return false;
  return sample.every(
    (row) =>
      row.length >= 5 &&
      typeof row[0] === "string" &&
      typeof row[1] === "string" &&
      (row[2] === null || typeof row[2] === "string") &&
      typeof row[3] === "string" &&
      typeof row[4] === "number",
  );
}

export function parseYomitanBankRows(rows) {
  const entries = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const isV3Shape = Array.isArray(row[5]) || (row.length >= 8 && typeof row[7] === "string");
    const definitions = isV3Shape ? row[5] : row.slice(5);
    const entry = makeEntry({
      term: row[0],
      reading: row[1],
      definitionTags: toStringList(row[2]),
      rules: typeof row[3] === "string" ? row[3].split(/\s+/).filter(Boolean) : [],
      score: row[4],
      definitions,
      sequence: isV3Shape ? row[6] : 0,
      tags: isV3Shape ? toStringList(row[7]) : [],
    });
    if (entry) entries.push(entry);
  }
  return entries;
}
