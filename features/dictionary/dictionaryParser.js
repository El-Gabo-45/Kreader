/**
 * Detección e importación de diccionarios: ZIP de Yomitan, ZIP de StarDict,
 * JSON, CSV/TSV y texto plano.
 */

import { unzipSync } from "fflate";
import { t } from "../../shared/i18n/index.js";
import {
  parseDelimitedDictionary,
  parseJsonDictionary,
  parseTextDictionary,
} from "./commonParser.js";
import { parseStarDictFiles } from "./stardictParser.js";
import { parseYomitanFiles } from "./yomitanParser.js";
import { getFileExtension } from "./dictionaryModel.js";
import { DictionaryError } from "./dictionaryError.js";

const decoder = new TextDecoder("utf-8");

export async function readFileBytes(file) {
  if (file instanceof Uint8Array) return file;
  if (file?.bytes instanceof Uint8Array) return file.bytes;
  if (typeof file?.arrayBuffer === "function") {
    try {
      return new Uint8Array(await file.arrayBuffer());
    } catch {
      // Continúa con FileReader para navegadores/entornos antiguos.
    }
  }
  if (typeof FileReader !== "undefined") {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(new Uint8Array(reader.result));
      reader.onerror = () => reject(new DictionaryError(t("dictionary.readFileFailed"), "invalid"));
      reader.readAsArrayBuffer(file);
    });
  }
  throw new DictionaryError(t("dictionary.readFileFailed"), "invalid");
}

function decodeText(bytes) {
  return decoder
    .decode(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))
    .replace(/^\uFEFF/, "");
}

function isZipBytes(bytes) {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)
  );
}

function normalizeZipFileName(path) {
  return String(path || "")
    .replaceAll("\\", "/")
    .replace(/^\.?\//, "");
}

function extractZip(bytes) {
  let files;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new DictionaryError(t("dictionary.zipUnzipFailed"), "invalid");
  }
  const normalized = {};
  for (const [name, data] of Object.entries(files || {})) {
    const path = normalizeZipFileName(name);
    if (!path || path.endsWith("/")) continue;
    normalized[path] = data;
  }
  if (Object.keys(normalized).length === 0) {
    throw new DictionaryError(t("dictionary.zipEmpty"), "invalid");
  }
  return normalized;
}

export function parseCommonDictionaryText(text, { fileName = "", sourceName = "" } = {}) {
  const extension = getFileExtension(fileName);
  if (extension === "json") {
    return parseJsonDictionary(text, { fileName, sourceName });
  }
  if (extension === "csv" || extension === "tsv") {
    return parseDelimitedDictionary(text, { fileName, sourceName });
  }
  if (extension === "txt" || extension === "text" || extension === "dict") {
    return parseTextDictionary(text, { fileName, sourceName });
  }
  const trimmed = String(text ?? "")
    .replace(/^\uFEFF/, "")
    .trimStart();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    return parseJsonDictionary(text, { fileName, sourceName });
  }
  const firstLines = trimmed.split(/\r?\n/).slice(0, 5).join("\n");
  if (firstLines.includes("\t")) return parseDelimitedDictionary(text, { fileName, sourceName });
  if (firstLines.includes(",") || firstLines.includes(";")) {
    return parseDelimitedDictionary(text, { fileName, sourceName });
  }
  return parseTextDictionary(text, { fileName, sourceName });
}

export function parseDictionaryZip(bytes, { fileName = "", sourceName = "" } = {}) {
  const files = extractZip(bytes);
  const names = Object.keys(files);
  if (names.some((name) => name.toLowerCase().endsWith("index.json"))) {
    return parseYomitanFiles(files, { sourceName });
  }
  if (names.some((name) => name.toLowerCase().endsWith(".ifo"))) {
    return parseStarDictFiles(files, { sourceName, fileName });
  }
  const dataCandidates = names.filter(
    (name) => /\.(json|csv|tsv|txt)$/i.test(name) && !/\/__MACOSX\//i.test(`/${name}`),
  );
  const priority = { json: 0, csv: 1, tsv: 2, txt: 3 };
  dataCandidates.sort((a, b) => {
    const ea = getFileExtension(a);
    const eb = getFileExtension(b);
    return (priority[ea] ?? 9) - (priority[eb] ?? 9) || a.localeCompare(b);
  });
  let lastError = null;
  for (const candidate of dataCandidates) {
    try {
      return parseCommonDictionaryText(decodeText(files[candidate]), {
        fileName: candidate.split("/").pop(),
        sourceName,
      });
    } catch (error) {
      lastError = error;
    }
  }
  if (lastError) throw lastError;
  throw new DictionaryError(t("dictionary.zipNoDictionary"), "unsupported");
}

export async function parseDictionaryFile(file, { sourceName = "" } = {}) {
  const fileName = String(file?.name || "diccionario");
  const extension = getFileExtension(fileName);
  if (["ifo", "idx", "dict", "dict.dz"].includes(extension)) {
    throw new DictionaryError(t("dictionary.stardictNeedsCompanions"), "needs-companion");
  }
  const bytes = await readFileBytes(file);
  if (!bytes || bytes.length === 0) {
    throw new DictionaryError(t("dictionary.emptyFile", { fileName }), "invalid");
  }
  if (extension === "zip" || isZipBytes(bytes)) {
    return parseDictionaryZip(bytes, { fileName, sourceName });
  }
  if (extension === "json" || extension === "csv" || extension === "tsv" || extension === "txt") {
    return parseCommonDictionaryText(decodeText(bytes), { fileName, sourceName });
  }
  if (!extension) {
    return parseCommonDictionaryText(decodeText(bytes), { fileName, sourceName });
  }
  throw new DictionaryError(t("dictionary.unsupportedFormat", { extension }), "unsupported");
}

export async function parseStarDictGroup(files, { sourceName = "" } = {}) {
  const fileMap = {};
  for (const file of files) {
    const name = normalizeZipFileName(file?.name || "");
    if (!name) continue;
    fileMap[name] = await readFileBytes(file);
  }
  return parseStarDictFiles(fileMap, {
    sourceName,
    fileName: files[0]?.name || "",
  });
}

export { isZipBytes };
