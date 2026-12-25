/**
 * Parser de diccionarios en JSON: listas, mapas de palabras y bancos Yomitan.
 */

import { t } from "../../shared/i18n/index.js";
import { extractCommonDefinitions, normalizeDefinitionList } from "./definitionNormalizer.js";
import { getFileBaseName, sanitizeDictionaryTitle } from "./dictionaryModel.js";
import { DictionaryError } from "./dictionaryError.js";
import {
  firstNonEmptyString,
  looksLikeYomitanBank,
  makeEntry,
  parseYomitanBankRows,
  toStringList,
} from "./dictionaryEntryFactory.js";

function extractDefinitionField(object) {
  if (!object || typeof object !== "object") return undefined;
  const keys = [
    "definitions",
    "definition",
    "meanings",
    "meaning",
    "glossary",
    "glosses",
    "gloss",
    "translations",
    "translation",
    "description",
    "descriptions",
    "content",
    "explanation",
    "explicacion",
    "explicación",
    "definicion",
    "definición",
    "definiciones",
    "significado",
    "significados",
    "traduccion",
    "traducción",
    "traducciones",
    "acepciones",
    "acepcion",
    "acepción",
    "value",
    "text",
  ];
  for (const key of keys) {
    if (object[key] !== undefined) return object[key];
  }
  return undefined;
}

function parseEntryObject(object) {
  if (!object || typeof object !== "object" || Array.isArray(object)) return null;
  const term = firstNonEmptyString(
    object.term,
    object.word,
    object.headword,
    object.expression,
    object.lemma,
    object.entry,
    object.key,
    object.termino,
    object.término,
    object.palabra,
    object.vocablo,
  );
  if (!term) return null;
  const reading = firstNonEmptyString(
    object.reading,
    object.pronunciation,
    object.phonetic,
    object.transcription,
    object.furigana,
    object.kana,
    object.lectura,
    object.pronunciacion,
    object.pronunciación,
  );
  const rawDefinitions = extractDefinitionField(object);
  const definitions = extractCommonDefinitions(rawDefinitions);
  if (definitions.length === 0) return null;
  const frequencyValue = object.frequency ?? object.frecuencia;
  const frequency =
    typeof frequencyValue === "string" || typeof frequencyValue === "number"
      ? String(frequencyValue)
      : "";
  return makeEntry({
    term,
    reading,
    definitions,
    tags: toStringList(object.tags ?? object.etiquetas ?? object.labels),
    definitionTags: toStringList(object.definitionTags ?? object.definition_tags),
    rules: toStringList(object.rules),
    score: object.score ?? object.rank ?? (typeof frequencyValue === "number" ? frequencyValue : 0),
    sequence: object.sequence ?? object.seq ?? 0,
    frequency,
    pitch: firstNonEmptyString(object.pitch, object.pitchAccent, object.accent),
    ipa: firstNonEmptyString(object.ipa, object.phonetic, object.pronunciation),
  });
}

function parseEntryRow(row) {
  if (!Array.isArray(row) || row.length < 2) return null;
  const term = firstNonEmptyString(row[0]);
  if (!term) return null;
  if (row.length === 2) {
    return makeEntry({ term, definitions: extractCommonDefinitions(row[1]) });
  }
  return makeEntry({
    term,
    reading: firstNonEmptyString(row[1]),
    definitions: extractCommonDefinitions(row.slice(2)),
  });
}

function parseEntryList(list) {
  const entries = [];
  for (const item of list) {
    let entry = null;
    if (Array.isArray(item)) entry = parseEntryRow(item);
    else if (item && typeof item === "object") entry = parseEntryObject(item);
    if (entry) entries.push(entry);
  }
  return entries;
}

function parseWordMap(map, metadataKeys = new Set()) {
  const entries = [];
  for (const [word, value] of Object.entries(map || {})) {
    if (!word || word.startsWith("$") || word.startsWith("_")) continue;
    if (metadataKeys.has(word)) continue;
    let entry = null;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const hasDefinitionFields =
        extractDefinitionField(value) !== undefined ||
        Array.isArray(value.definitions) ||
        (Array.isArray(value.meanings) && !value.tag);
      if (hasDefinitionFields) {
        entry = parseEntryObject({ term: word, ...value });
      } else if (value.type || value.tag) {
        entry = makeEntry({ term: word, definitions: [value] });
      }
    }
    if (!entry) {
      entry = makeEntry({ term: word, definitions: extractCommonDefinitions(value) });
    }
    if (entry) entries.push(entry);
  }
  return entries;
}

const JSON_METADATA_KEYS = new Set([
  "title",
  "name",
  "dictionary",
  "dictionaryTitle",
  "description",
  "author",
  "revision",
  "version",
  "format",
  "type",
  "language",
  "lang",
  "sourceLanguage",
  "targetLanguage",
  "definitionLanguage",
  "entries",
  "words",
  "terms",
  "dictionaryEntries",
]);

function extractLanguage(value) {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value))
    return value.map((item) => extractLanguage(item)).filter(Boolean)[0] || "";
  if (value && typeof value === "object") {
    for (const key of ["code", "id", "name", "language"]) {
      const found = extractLanguage(value[key]);
      if (found) return found;
    }
  }
  return "";
}

export function parseJsonDictionary(text, { fileName = "", sourceName = "" } = {}) {
  let data;
  try {
    data = JSON.parse(String(text ?? "").replace(/^\uFEFF/, ""));
  } catch {
    throw new DictionaryError(
      t("dictionary.invalidJson", {
        fileName: fileName || t("dictionary.defaultFileName"),
      }),
      "invalid",
    );
  }

  if (Array.isArray(data) && looksLikeYomitanBank(data)) {
    const entries = parseYomitanBankRows(data);
    if (entries.length === 0) {
      throw new DictionaryError(t("dictionary.emptyJsonBank"), "invalid");
    }
    return {
      title: sanitizeDictionaryTitle(getFileBaseName(fileName), t("dictionary.jsonTitle")),
      format: "json",
      revision: "1",
      sourceLanguage: "",
      targetLanguage: "",
      author: "",
      description: "",
      sourceName,
      entries,
      kanji: [],
      tagMeta: {},
    };
  }

  let title = "";
  let sourceLanguage = "";
  let targetLanguage = "";
  let author = "";
  let description = "";
  let revision = "1";
  let entries = [];

  if (Array.isArray(data)) {
    entries = parseEntryList(data);
  } else if (data && typeof data === "object") {
    title = firstNonEmptyString(data.title, data.name, data.dictionaryTitle);
    sourceLanguage = extractLanguage(
      data.sourceLanguage ?? data.language ?? data.lang ?? data.source,
    );
    targetLanguage = extractLanguage(data.targetLanguage ?? data.definitionLanguage ?? data.target);
    author = firstNonEmptyString(data.author, data.creator, data.autor);
    description = firstNonEmptyString(data.description, data.descripcion, data.descripción);
    revision = firstNonEmptyString(data.revision, data.version) || "1";

    const container =
      data.entries ?? data.words ?? data.terms ?? data.dictionaryEntries ?? data.dictionary;
    if (Array.isArray(container)) {
      entries = parseEntryList(container);
    } else if (container && typeof container === "object") {
      entries = parseWordMap(container);
    } else {
      const singleEntry = parseEntryObject(data);
      if (singleEntry) {
        entries = [singleEntry];
      } else {
        const keys = Object.keys(data);
        const hasMetadata = keys.some((key) => JSON_METADATA_KEYS.has(key));
        const candidateKeys = keys.filter((key) => {
          if (key.startsWith("$") || key.startsWith("_")) return false;
          return !(hasMetadata && JSON_METADATA_KEYS.has(key));
        });
        if (candidateKeys.length > 0) {
          const map = {};
          for (const key of candidateKeys) map[key] = data[key];
          entries = parseWordMap(map);
        }
      }
    }
  }

  if (entries.length === 0) {
    throw new DictionaryError(t("dictionary.noJsonEntries"), "invalid");
  }

  return {
    title: sanitizeDictionaryTitle(title, getFileBaseName(fileName) || t("dictionary.jsonTitle")),
    format: "json",
    revision: String(revision || "1"),
    sourceLanguage,
    targetLanguage,
    author,
    description,
    sourceName,
    entries,
    kanji: [],
    tagMeta: {},
  };
}

// --- CSV / TSV ----------------------------------------------------------
