/**
 * Lector de diccionarios Yomitan (formato ZIP con index.json, term_bank_*.json,
 * term_meta_bank_*.json, kanji_bank_*.json, kanji_meta_bank_*.json y
 * tag_bank_*.json). No depende de la extensión Yomitan.
 */

import { normalizeDefinitionList } from "./definitionNormalizer.js";
import { sanitizeDictionaryTitle } from "./dictionaryModel.js";
import { DictionaryError } from "./dictionaryError.js";

const decoder = new TextDecoder("utf-8");

function decodeText(bytes) {
  return decoder
    .decode(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))
    .replace(/^\uFEFF/, "");
}

function normalizeZipPath(path) {
  return String(path || "")
    .replaceAll("\\", "/")
    .replace(/^\.?\//, "");
}

function parseJsonFile(files, fileName) {
  const bytes = files.get(fileName);
  if (!bytes) return null;
  try {
    return JSON.parse(decodeText(bytes));
  } catch {
    throw new DictionaryError(
      `El archivo «${fileName}» del diccionario Yomitan no contiene JSON válido.`,
      "invalid",
    );
  }
}

function splitTags(value) {
  return String(value ?? "")
    .split(/[\s,]+/)
    .map((tag) => tag.trim())
    .filter(Boolean);
}

function sortBankFiles(files, prefix) {
  const pattern = new RegExp(`^${prefix}_(\\d+)\\.json$`);
  return Array.from(files.keys())
    .map((name) => {
      const match = name.match(pattern);
      return match ? { name, order: Number(match[1]) } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.order - b.order)
    .map((item) => item.name);
}

function resolveRootFiles(fileObject) {
  const entries = new Map();
  for (const [rawPath, bytes] of Object.entries(fileObject || {})) {
    const path = normalizeZipPath(rawPath);
    if (!path || path.endsWith("/")) continue;
    entries.set(path, bytes);
  }
  if (entries.size === 0) {
    throw new DictionaryError("El archivo ZIP está vacío.", "invalid");
  }

  const indexCandidates = Array.from(entries.keys())
    .filter((path) => path === "index.json" || path.endsWith("/index.json"))
    .sort((a, b) => a.split("/").length - b.split("/").length);
  if (indexCandidates.length === 0) {
    throw new DictionaryError(
      "El ZIP no contiene index.json; no parece un diccionario Yomitan.",
      "invalid",
    );
  }

  const indexKey = indexCandidates[0];
  const prefix = indexKey.slice(0, indexKey.length - "index.json".length);
  const rootFiles = new Map();
  for (const [path, bytes] of entries) {
    if (prefix && !path.startsWith(prefix)) continue;
    const relative = prefix ? path.slice(prefix.length) : path;
    if (!relative || relative.includes("/")) continue;
    rootFiles.set(relative, bytes);
  }
  return rootFiles;
}

function parseIndex(files) {
  const index = parseJsonFile(files, "index.json");
  if (!index || typeof index !== "object" || Array.isArray(index)) {
    throw new DictionaryError("El index.json del diccionario Yomitan no es válido.", "invalid");
  }
  const rawVersion =
    typeof index.format === "number"
      ? index.format
      : typeof index.version === "number"
        ? index.version
        : Number(index.format ?? index.version);
  if (!Number.isInteger(rawVersion) || rawVersion < 1 || rawVersion > 3) {
    throw new DictionaryError(
      "Formato de diccionario Yomitan no reconocido. Se admite format/version 1, 2 o 3.",
      "unsupported",
    );
  }
  if (!index.title || !index.revision) {
    throw new DictionaryError(
      "El index.json de Yomitan debe incluir título (title) y revisión (revision).",
      "invalid",
    );
  }
  return {
    title: sanitizeDictionaryTitle(index.title, "Diccionario Yomitan"),
    formatVersion: rawVersion,
    revision: String(index.revision),
    sourceLanguage: typeof index.sourceLanguage === "string" ? index.sourceLanguage : "",
    targetLanguage: typeof index.targetLanguage === "string" ? index.targetLanguage : "",
    author: typeof index.author === "string" ? index.author : "",
    description: typeof index.description === "string" ? index.description : "",
  };
}

function parseTermEntry(row, formatVersion) {
  if (!Array.isArray(row) || row.length < 5) return null;
  const term = String(row[0] ?? "").trim();
  if (!term) return null;
  const readingRaw = String(row[1] ?? "").trim();
  const definitionTags = splitTags(row[2]);
  const rules = splitTags(row[3]);
  const score = Number(row[4]) || 0;

  let rawDefinitions;
  let sequence = 0;
  let termTags = [];
  if (formatVersion === 1) {
    rawDefinitions = row.slice(5);
  } else {
    rawDefinitions = row[5];
    sequence = Number.isInteger(row[6]) ? row[6] : Number(row[6]) || 0;
    termTags = splitTags(row[7]);
    if (!Array.isArray(rawDefinitions)) {
      rawDefinitions = rawDefinitions == null ? [] : [rawDefinitions];
    }
  }

  const definitions = normalizeDefinitionList(rawDefinitions);
  if (definitions.length === 0) return null;
  return {
    term,
    reading: readingRaw || term,
    definitionTags,
    rules,
    score,
    definitions,
    sequence,
    termTags,
    frequency: "",
    pitch: "",
    ipa: "",
  };
}

function parseFrequencyValue(data) {
  if (data == null) return "";
  if (typeof data === "string" || typeof data === "number") return String(data);
  if (typeof data === "object") {
    if (data.displayValue !== undefined && data.displayValue !== null && data.displayValue !== "") {
      return String(data.displayValue);
    }
    if (data.value !== undefined) return parseFrequencyValue(data.value);
    if (data.frequency !== undefined) return parseFrequencyValue(data.frequency);
  }
  return "";
}

function formatPitchData(data) {
  if (!data || typeof data !== "object") return { reading: "", value: "" };
  const reading = typeof data.reading === "string" ? data.reading : "";
  const pitches = Array.isArray(data.pitches) ? data.pitches : [];
  const positions = [];
  for (const pitch of pitches) {
    if (!pitch || typeof pitch !== "object") continue;
    const position = pitch.position;
    if (typeof position === "string" && position) positions.push(position);
    else if (typeof position === "number" && Number.isFinite(position))
      positions.push(String(position));
  }
  const unique = Array.from(new Set(positions));
  return { reading, value: unique.length ? `[${unique.join(", ")}]` : "" };
}

function formatIpaData(data) {
  if (!data || typeof data !== "object") return { reading: "", value: "" };
  const reading = typeof data.reading === "string" ? data.reading : "";
  const transcriptions = Array.isArray(data.transcriptions) ? data.transcriptions : [];
  const values = transcriptions
    .map((item) => (item && typeof item === "object" ? String(item.ipa ?? "").trim() : ""))
    .filter(Boolean);
  return { reading, value: Array.from(new Set(values)).join(", ") };
}

function metaKey(term, reading) {
  return reading ? `${term}\u0000${reading}` : `${term}\u0000`;
}

function appendMeta(exactMap, termMap, term, reading, value) {
  if (!term || !value) return;
  if (reading) {
    const key = metaKey(term, reading);
    const previous = exactMap.get(key);
    exactMap.set(key, previous ? `${previous}, ${value}` : value);
    return;
  }
  const previous = termMap.get(term);
  termMap.set(term, previous ? `${previous}, ${value}` : value);
}

function parseTermMeta(files) {
  const frequencyExact = new Map();
  const frequencyTerm = new Map();
  const pitchExact = new Map();
  const pitchTerm = new Map();
  const ipaExact = new Map();
  const ipaTerm = new Map();

  for (const fileName of sortBankFiles(files, "term_meta_bank")) {
    const rows = parseJsonFile(files, fileName);
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 3) continue;
      const term = String(row[0] ?? "").trim();
      const mode = String(row[1] ?? "");
      const data = row[2];
      if (!term) continue;
      if (mode === "freq") {
        if (data && typeof data === "object" && !Array.isArray(data) && data.reading) {
          appendMeta(
            frequencyExact,
            frequencyTerm,
            term,
            String(data.reading),
            parseFrequencyValue(data.frequency),
          );
        } else {
          appendMeta(frequencyExact, frequencyTerm, term, "", parseFrequencyValue(data));
        }
      } else if (mode === "pitch") {
        const pitch = formatPitchData(data);
        appendMeta(pitchExact, pitchTerm, term, pitch.reading, pitch.value);
      } else if (mode === "ipa") {
        const ipa = formatIpaData(data);
        appendMeta(ipaExact, ipaTerm, term, ipa.reading, ipa.value);
      }
    }
  }
  return { frequencyExact, frequencyTerm, pitchExact, pitchTerm, ipaExact, ipaTerm };
}

function applyTermMeta(entry, meta) {
  const key = metaKey(entry.term, entry.reading);
  entry.frequency = meta.frequencyExact.get(key) ?? meta.frequencyTerm.get(entry.term) ?? "";
  entry.pitch = meta.pitchExact.get(key) ?? meta.pitchTerm.get(entry.term) ?? "";
  entry.ipa = meta.ipaExact.get(key) ?? meta.ipaTerm.get(entry.term) ?? "";
  return entry;
}

function parseKanjiEntry(row, formatVersion) {
  if (!Array.isArray(row) || row.length < 4) return null;
  const character = String(row[0] ?? "").trim();
  if (!character) return null;
  const onyomi = splitTags(row[1]);
  const kunyomi = splitTags(row[2]);
  const tags = splitTags(row[3]);
  let rawMeanings = [];
  let stats = {};
  if (formatVersion === 1) {
    rawMeanings = row.slice(4);
  } else {
    rawMeanings = Array.isArray(row[4]) ? row[4] : row.slice(4, 5);
    if (row[5] && typeof row[5] === "object" && !Array.isArray(row[5])) {
      stats = row[5];
    }
  }
  const meanings = rawMeanings.map((item) => String(item ?? "").trim()).filter(Boolean);
  return {
    character,
    onyomi,
    kunyomi,
    tags,
    meanings,
    stats,
    frequency: "",
  };
}

function parseKanjiMeta(files) {
  const map = new Map();
  for (const fileName of sortBankFiles(files, "kanji_meta_bank")) {
    const rows = parseJsonFile(files, fileName);
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 3) continue;
      if (String(row[1] ?? "") !== "freq") continue;
      const character = String(row[0] ?? "").trim();
      const value = parseFrequencyValue(row[2]);
      if (!character || !value) continue;
      const previous = map.get(character);
      map.set(character, previous ? `${previous}, ${value}` : value);
    }
  }
  return map;
}

function parseTagMeta(files) {
  const tagMeta = {};
  for (const fileName of sortBankFiles(files, "tag_bank")) {
    const rows = parseJsonFile(files, fileName);
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 5) continue;
      const name = String(row[0] ?? "").trim();
      if (!name) continue;
      tagMeta[name] = {
        name,
        category: String(row[1] ?? ""),
        order: Number(row[2]) || 0,
        notes: String(row[3] ?? ""),
        score: Number(row[4]) || 0,
      };
    }
  }
  return tagMeta;
}

export function parseYomitanFiles(rawFiles, { sourceName = "" } = {}) {
  const files = resolveRootFiles(rawFiles);
  const index = parseIndex(files);
  const termFiles = sortBankFiles(files, "term_bank");
  if (termFiles.length === 0) {
    throw new DictionaryError(
      "El ZIP de Yomitan no contiene archivos term_bank_*.json.",
      "invalid",
    );
  }

  const entries = [];
  for (const fileName of termFiles) {
    const rows = parseJsonFile(files, fileName);
    if (!Array.isArray(rows)) {
      throw new DictionaryError(
        `El archivo «${fileName}» no contiene una lista de términos.`,
        "invalid",
      );
    }
    for (const row of rows) {
      const entry = parseTermEntry(row, index.formatVersion);
      if (entry) entries.push(entry);
    }
  }
  if (entries.length === 0) {
    throw new DictionaryError("El diccionario Yomitan no contiene términos válidos.", "invalid");
  }

  const termMeta = parseTermMeta(files);
  for (const entry of entries) applyTermMeta(entry, termMeta);

  const kanji = [];
  for (const fileName of sortBankFiles(files, "kanji_bank")) {
    const rows = parseJsonFile(files, fileName);
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      const entry = parseKanjiEntry(row, index.formatVersion);
      if (entry) kanji.push(entry);
    }
  }
  const kanjiMeta = parseKanjiMeta(files);
  for (const entry of kanji) {
    entry.frequency = kanjiMeta.get(entry.character) || "";
  }

  return {
    ...index,
    format: "yomitan",
    sourceName,
    entries,
    kanji,
    tagMeta: parseTagMeta(files),
  };
}

export { decodeText, normalizeZipPath };
