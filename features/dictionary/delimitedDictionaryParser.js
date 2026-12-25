/**
 * Parsers de diccionarios delimitados (CSV/TSV) y de texto plano.
 */

import { t } from "../../shared/i18n/index.js";
import { htmlToText, normalizeDefinitionList } from "./definitionNormalizer.js";
import { getFileBaseName, sanitizeDictionaryTitle } from "./dictionaryModel.js";
import { DictionaryError } from "./dictionaryError.js";
import { makeEntry, toStringList } from "./dictionaryEntryFactory.js";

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
    throw new DictionaryError(t("dictionary.emptyCsv"), "invalid");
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
    throw new DictionaryError(t("dictionary.noCsvEntries"), "invalid");
  }

  return {
    title: sanitizeDictionaryTitle(
      getFileBaseName(fileName),
      format === "tsv" ? t("dictionary.tsvTitle") : t("dictionary.csvTitle"),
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
    throw new DictionaryError(t("dictionary.noTextEntries"), "invalid");
  }

  return {
    title: sanitizeDictionaryTitle(title || getFileBaseName(fileName), t("dictionary.textTitle")),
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

