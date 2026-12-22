/**
 * Lectores de diccionarios comunes: JSON (lista, mapa de palabras o banco
 * Yomitan), CSV/TSV con o sin cabecera y texto plano `término: definición`.
 */

import {
  extractCommonDefinitions,
  htmlToText,
  normalizeDefinitionList,
} from "./definitionNormalizer.js";
import {
  getFileBaseName,
  normalizeWhitespace,
  sanitizeDictionaryTitle,
} from "./dictionaryModel.js";
import { DictionaryError } from "./dictionaryError.js";

const decoder = new TextDecoder("utf-8");

function decodeText(bytes) {
  const text = decoder.decode(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  return text.replace(/^\uFEFF/, "");
}

function firstNonEmptyString(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

function toStringList(value) {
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

function normalizeScore(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function makeEntry({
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

function looksLikeYomitanBank(rows) {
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

function parseYomitanBankRows(rows) {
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
      `El archivo JSON «${fileName || "diccionario"}» no es válido.`,
      "invalid",
    );
  }

  if (Array.isArray(data) && looksLikeYomitanBank(data)) {
    const entries = parseYomitanBankRows(data);
    if (entries.length === 0) {
      throw new DictionaryError(
        "El banco de términos JSON no contiene entradas válidas.",
        "invalid",
      );
    }
    return {
      title: sanitizeDictionaryTitle(getFileBaseName(fileName), "Diccionario JSON"),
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
    throw new DictionaryError(
      "No se encontraron entradas válidas en el diccionario JSON. Usa una lista de objetos, un mapa palabra→definición o un banco de términos de Yomitan.",
      "invalid",
    );
  }

  return {
    title: sanitizeDictionaryTitle(title, getFileBaseName(fileName) || "Diccionario JSON"),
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

function parseDelimitedRows(text, delimiter) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  const source = String(text ?? "").replace(/^\uFEFF/, "");
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (inQuotes) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"' && field === "") {
      inQuotes = true;
      continue;
    }
    if (char === delimiter) {
      row.push(field);
      field = "";
      continue;
    }
    if (char === "\n" || char === "\r") {
      if (char === "\r" && source[index + 1] === "\n") index += 1;
      row.push(field);
      field = "";
      if (row.some((cell) => cell.trim() !== "")) rows.push(row);
      row = [];
      continue;
    }
    field += char;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.trim() !== "")) rows.push(row);
  }
  return rows;
}

function detectDelimiter(text, fileName) {
  const extension = String(fileName || "")
    .toLowerCase()
    .split(".")
    .pop();
  if (extension === "tsv") return "\t";
  const sampleLines = String(text ?? "")
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "")
    .slice(0, 5);
  const sample = sampleLines.join("\n");
  const counts = {
    "\t": (sample.match(/\t/g) || []).length,
    ",": (sample.match(/,/g) || []).length,
    ";": (sample.match(/;/g) || []).length,
  };
  if (extension === "csv") {
    if (counts[","] > 0) return ",";
    if (counts[";"] > 0) return ";";
    if (counts["\t"] > 0) return "\t";
    return ",";
  }
  let best = ",";
  let bestCount = 0;
  for (const delimiter of ["\t", ",", ";"]) {
    if (counts[delimiter] > bestCount) {
      best = delimiter;
      bestCount = counts[delimiter];
    }
  }
  return best;
}

function normalizeHeader(value) {
  return String(value ?? "")
    .trim()
    .toLocaleLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\s_-]+/g, "");
}

const HEADER_ALIASES = {
  term: new Set([
    "term",
    "terms",
    "word",
    "words",
    "headword",
    "expression",
    "entry",
    "lemma",
    "termino",
    "palabra",
    "vocablo",
    "entrada",
    "lema",
  ]),
  reading: new Set([
    "reading",
    "pronunciation",
    "phonetic",
    "transcription",
    "furigana",
    "kana",
    "lectura",
    "pronunciacion",
  ]),
  definition: new Set([
    "definition",
    "definitions",
    "meaning",
    "meanings",
    "gloss",
    "glosses",
    "translation",
    "translations",
    "description",
    "content",
    "definicion",
    "definiciones",
    "significado",
    "significados",
    "traduccion",
    "traducciones",
    "explicacion",
    "explicaciones",
    "acepcion",
    "acepciones",
  ]),
  tags: new Set(["tags", "tag", "labels", "label", "etiquetas", "categoria", "categories"]),
  score: new Set(["score", "frequency", "freq", "rank", "prioridad", "frecuencia"]),
};

function findHeaderColumn(row, aliases) {
  for (let index = 0; index < row.length; index += 1) {
    if (aliases.has(normalizeHeader(row[index]))) return index;
  }
  return -1;
}

function detectHeader(row) {
  if (!Array.isArray(row) || row.length < 2) return null;
  const term = findHeaderColumn(row, HEADER_ALIASES.term);
  const definition = findHeaderColumn(row, HEADER_ALIASES.definition);
  if (term < 0 && definition < 0) return null;
  return {
    term: term >= 0 ? term : 0,
    reading: findHeaderColumn(row, HEADER_ALIASES.reading),
    definition,
    tags: findHeaderColumn(row, HEADER_ALIASES.tags),
    score: findHeaderColumn(row, HEADER_ALIASES.score),
  };
}

export function parseDelimitedDictionary(text, { fileName = "", sourceName = "" } = {}) {
  const delimiter = detectDelimiter(text, fileName);
  const rows = parseDelimitedRows(text, delimiter);
  if (rows.length === 0) {
    throw new DictionaryError("El archivo CSV/TSV está vacío.", "invalid");
  }
  const header = detectHeader(rows[0]);
  const dataRows = header ? rows.slice(1) : rows;
  const format = delimiter === "\t" ? "tsv" : "csv";
  const entries = [];

  for (const row of dataRows) {
    if (!row || row.every((cell) => String(cell).trim() === "")) continue;
    let term = "";
    let reading = "";
    let definitionCells = [];
    let tagCells = [];
    let scoreValue = 0;

    if (header) {
      term = String(row[header.term] ?? "").trim();
      reading = header.reading >= 0 ? String(row[header.reading] ?? "").trim() : "";
      definitionCells =
        header.definition >= 0 ? [row[header.definition] ?? ""] : row.slice(header.term + 1);
      tagCells = header.tags >= 0 && row[header.tags] ? toStringList(row[header.tags]) : [];
      scoreValue = header.score >= 0 ? row[header.score] : 0;
    } else if (row.length >= 3) {
      term = String(row[0] ?? "").trim();
      reading = String(row[1] ?? "").trim();
      definitionCells = row.slice(2);
    } else {
      term = String(row[0] ?? "").trim();
      definitionCells = [row[1] ?? ""];
    }

    if (!term) continue;
    const definitions = definitionCells
      .map((cell) => htmlToText(String(cell ?? "")))
      .filter(Boolean);
    const entry = makeEntry({
      term,
      reading,
      definitions,
      tags: tagCells,
      score: scoreValue,
    });
    if (entry) entries.push(entry);
  }

  if (entries.length === 0) {
    throw new DictionaryError(
      "No se encontraron entradas válidas en el archivo CSV/TSV.",
      "invalid",
    );
  }

  return {
    title: sanitizeDictionaryTitle(
      getFileBaseName(fileName),
      format === "tsv" ? "Diccionario TSV" : "Diccionario CSV",
    ),
    format,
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

// --- Texto plano --------------------------------------------------------

export function parseTextDictionary(text, { fileName = "", sourceName = "" } = {}) {
  const lines = String(text ?? "")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n");
  const entries = [];
  let title = "";
  let current = null;

  function flush() {
    if (!current) return;
    const definitions = normalizeDefinitionList([htmlToText(current.definitionLines.join("\n"))]);
    if (current.term && definitions.length > 0) {
      const entry = makeEntry({
        term: current.term,
        reading: current.reading,
        definitions,
        tags: current.tags,
      });
      if (entry) entries.push(entry);
    }
    current = null;
  }

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, "");
    const trimmed = line.trim();
    if (!trimmed) {
      flush();
      continue;
    }
    if (trimmed.startsWith("#")) {
      const titleMatch = trimmed.match(/^#\s*(?:title|título|titulo|name)\s*:\s*(.+)$/i);
      if (titleMatch && !title) title = titleMatch[1].trim();
      continue;
    }
    if (/^\s+/.test(line) && current) {
      current.definitionLines.push(trimmed);
      continue;
    }
    const match = trimmed.match(/^(.+?)(?:\t|:|=|\s+[-–—]\s+)\s*(.+)$/);
    if (match) {
      flush();
      current = {
        term: match[1].trim(),
        reading: "",
        definitionLines: [match[2].trim()],
        tags: [],
      };
      continue;
    }
    if (current && current.definitionLines.length > 0) {
      current.definitionLines.push(trimmed);
      continue;
    }
    flush();
    current = { term: trimmed, reading: "", definitionLines: [], tags: [] };
  }
  flush();

  if (entries.length === 0) {
    throw new DictionaryError(
      "No se encontraron entradas en el archivo de texto. Usa líneas «término: definición».",
      "invalid",
    );
  }

  return {
    title: sanitizeDictionaryTitle(title || getFileBaseName(fileName), "Diccionario de texto"),
    format: "text",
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

export { decodeText, normalizeWhitespace };
