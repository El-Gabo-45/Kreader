/**
 * Soporte para diccionarios StarDict: .ifo + .idx + .dict (o .dict.dz).
 * Normalmente se importan juntos desde un ZIP o seleccionando los tres
 * archivos a la vez en el selector.
 */

import { gunzipSync } from "fflate";
import { htmlToText, normalizeDefinitionList } from "./definitionNormalizer.js";
import { sanitizeDictionaryTitle } from "./dictionaryModel.js";
import { DictionaryError } from "./dictionaryError.js";

const decoder = new TextDecoder("utf-8");

function decodeText(bytes) {
  return decoder.decode(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
}

function normalizePath(path) {
  return String(path || "")
    .replaceAll("\\", "/")
    .replace(/^\.?\//, "");
}

function parseIfo(bytes) {
  const data = {};
  for (const rawLine of decodeText(bytes)
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const equals = line.indexOf("=");
    if (equals <= 0) continue;
    const key = line.slice(0, equals).trim().toLowerCase();
    data[key] = line.slice(equals + 1).trim();
  }
  return data;
}

function parseIdx(bytes, offsetBits = 32) {
  const entries = [];
  let position = 0;
  while (position < bytes.length) {
    const zero = bytes.indexOf(0, position);
    if (zero < 0) break;
    const word = decodeText(bytes.subarray(position, zero));
    position = zero + 1;
    let offset;
    if (Number(offsetBits) === 64) {
      if (position + 12 > bytes.length) break;
      const view = new DataView(bytes.buffer, bytes.byteOffset + position, 12);
      offset = Number(view.getBigUint64(0, false));
      const size = view.getUint32(8, false);
      position += 12;
      if (word) entries.push({ word, offset, size });
    } else {
      if (position + 8 > bytes.length) break;
      const view = new DataView(bytes.buffer, bytes.byteOffset + position, 8);
      offset = view.getUint32(0, false);
      const size = view.getUint32(4, false);
      position += 8;
      if (word) entries.push({ word, offset, size });
    }
  }
  return entries;
}

function convertStarDictField(type, fieldBytes) {
  const lower = String(type || "m").toLowerCase();
  if (type === "W" || type === "P") return "";
  const raw = decodeText(fieldBytes).replace(/\0+$/g, "").trim();
  if (!raw) return "";
  if (lower === "h" || lower === "g" || lower === "x") {
    return htmlToText(raw);
  }
  return raw;
}

function readUpperField(bytes, position) {
  if (position + 4 > bytes.length) return { field: new Uint8Array(0), next: bytes.length };
  const view = new DataView(bytes.buffer, bytes.byteOffset + position, 4);
  const size = view.getUint32(0, false);
  const start = position + 4;
  const end = Math.min(bytes.length, start + size);
  return { field: bytes.subarray(start, end), next: end };
}

function readLowerField(bytes, position) {
  const zero = bytes.indexOf(0, position);
  if (zero < 0) return { field: bytes.subarray(position), next: bytes.length };
  return { field: bytes.subarray(position, zero), next: zero + 1 };
}

function extractRecordText(record, sametypesequence) {
  const parts = [];
  if (sametypesequence) {
    const types = sametypesequence.split("");
    let position = 0;
    for (let index = 0; index < types.length; index += 1) {
      const type = types[index];
      if (position >= record.length) break;
      const isLast = index === types.length - 1;
      if (isLast) {
        const text = convertStarDictField(type, record.subarray(position));
        if (text) parts.push(text);
        break;
      }
      if (/[a-z]/.test(type)) {
        const { field, next } = readLowerField(record, position);
        position = next;
        const text = convertStarDictField(type, field);
        if (text) parts.push(text);
      } else {
        const { field, next } = readUpperField(record, position);
        position = next;
        const text = convertStarDictField(type, field);
        if (text) parts.push(text);
      }
    }
  } else {
    let position = 0;
    while (position < record.length) {
      const type = String.fromCharCode(record[position]);
      position += 1;
      if (/[a-z]/.test(type)) {
        const { field, next } = readLowerField(record, position);
        position = next;
        const text = convertStarDictField(type, field);
        if (text) parts.push(text);
      } else if (/[A-Z]/.test(type)) {
        const { field, next } = readUpperField(record, position);
        position = next;
        const text = convertStarDictField(type, field);
        if (text) parts.push(text);
      } else {
        break;
      }
    }
  }
  return parts.join("\n").trim();
}

function findMatchingFile(files, basePath, extensions) {
  for (const extension of extensions) {
    const exact = `${basePath}${extension}`;
    if (files.has(exact)) return { path: exact, bytes: files.get(exact), extension };
  }
  return null;
}

export function parseStarDictFiles(fileObject, { sourceName = "", fileName = "" } = {}) {
  const files = new Map();
  for (const [rawPath, bytes] of Object.entries(fileObject || {})) {
    const path = normalizePath(rawPath);
    if (!path || path.endsWith("/")) continue;
    files.set(path, bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  }

  const ifoPath = Array.from(files.keys())
    .filter((path) => path.toLowerCase().endsWith(".ifo"))
    .sort((a, b) => a.split("/").length - b.split("/").length)[0];
  if (!ifoPath) {
    throw new DictionaryError(
      "No se encontró el archivo .ifo necesario para importar un diccionario StarDict.",
      "invalid",
    );
  }

  const basePath = ifoPath.slice(0, ifoPath.length - ".ifo".length);
  const idxFile = findMatchingFile(files, basePath, [".idx", ".idx.gz"]);
  const dictFile = findMatchingFile(files, basePath, [".dict", ".dict.dz"]);
  if (!idxFile || !dictFile) {
    throw new DictionaryError(
      "Un diccionario StarDict necesita los archivos .ifo, .idx y .dict (o .dict.dz). Selecciónalos todos juntos o impórtalos dentro de un ZIP.",
      "invalid",
    );
  }

  const info = parseIfo(files.get(ifoPath));
  let idxBytes = idxFile.bytes;
  if (idxFile.extension === ".idx.gz") {
    try {
      idxBytes = gunzipSync(idxBytes);
    } catch {
      throw new DictionaryError(
        "No se pudo descomprimir el archivo .idx.gz de StarDict.",
        "invalid",
      );
    }
  }
  let dictBytes = dictFile.bytes;
  if (dictFile.extension === ".dict.dz") {
    try {
      dictBytes = gunzipSync(dictBytes);
    } catch {
      throw new DictionaryError(
        "No se pudo descomprimir el archivo .dict.dz de StarDict.",
        "invalid",
      );
    }
  }

  const idxEntries = parseIdx(idxBytes, info.idxoffsetbits || 32);
  if (idxEntries.length === 0) {
    throw new DictionaryError(
      "El índice .idx del diccionario StarDict está vacío o no es válido.",
      "invalid",
    );
  }

  const entries = [];
  for (const item of idxEntries) {
    if (item.offset >= dictBytes.length || item.size <= 0) continue;
    const end = Math.min(dictBytes.length, item.offset + item.size);
    const record = dictBytes.subarray(item.offset, end);
    const text = extractRecordText(record, info.sametypesequence || "");
    const definitions = normalizeDefinitionList([text]);
    if (definitions.length === 0) continue;
    entries.push({
      term: item.word,
      reading: item.word,
      definitions,
      tags: [],
      definitionTags: [],
      rules: [],
      score: 0,
      sequence: entries.length,
      frequency: "",
      pitch: "",
      ipa: "",
    });
  }

  if (entries.length === 0) {
    throw new DictionaryError(
      "El diccionario StarDict no contiene definiciones de texto legibles.",
      "invalid",
    );
  }

  const fallbackTitle =
    String(fileName || "")
      .replaceAll("\\", "/")
      .split("/")
      .pop()
      .replace(/\.(ifo|zip)$/i, "") ||
    basePath.split("/").pop() ||
    "Diccionario StarDict";

  return {
    title: sanitizeDictionaryTitle(info.bookname || fallbackTitle, "Diccionario StarDict"),
    format: "stardict",
    revision: String(info.version || "1"),
    sourceLanguage: String(info.source_lang || ""),
    targetLanguage: String(info.target_lang || ""),
    author: String(info.author || ""),
    description: String(info.description || ""),
    sourceName,
    entries,
    kanji: [],
    tagMeta: {},
  };
}
