/**
 * Fonemización japonesa para las voces Piper (OpenJTalk + NAIST-JDIC).
 *
 * sherpa-onnx no incluye espeak-ng para japonés: las voces japonesas esperan
 * fonemas IPA con marcas de prosodia (`↑`, `↓`, `#`, `,`, `.`, `?`). Este
 * módulo carga bajo demanda el frontal OpenJTalk compilado a WASM
 * (`@yomiscript/ja-accent`) y su diccionario (`receptron/yomiscript-ja-dict`),
 * y convierte las etiquetas full-context en codepoints compatibles con
 * `phoneme_id_map` / `tokens.txt` del modelo Piper.
 */

import { gunzipSync } from "fflate";

export const JAPANESE_PHONEMIZER_VERSION = "1";

export const JAPANESE_DICT_FILES = [
  "metadata.json",
  "char_def.bin",
  "matrix.mtx",
  "dict.da",
  "dict.vals",
  "dict.wordsidx",
  "dict.words",
  "unk.bin",
];

const OPENJTALK_TO_IPA = {
  a: "a",
  i: "i",
  u: "ɯ",
  e: "e",
  o: "o",
  k: "k",
  ky: "kʲ",
  kw: "kʷ",
  g: "ɡ",
  gy: "ɡʲ",
  gw: "ɡʷ",
  s: "s",
  sh: "ɕ",
  z: "z",
  j: "dʑ",
  t: "t",
  ts: "ts",
  ty: "tʲ",
  ch: "tɕ",
  d: "d",
  dy: "dʲ",
  n: "n",
  ny: "nʲ",
  h: "h",
  hy: "hʲ",
  f: "ɸ",
  b: "b",
  by: "bʲ",
  p: "p",
  py: "pʲ",
  m: "m",
  my: "mʲ",
  y: "j",
  r: "ɾ",
  ry: "ɾʲ",
  w: "w",
  v: "v",
  N: "ɴ",
  cl: "ʔ",
};

const DEVOICED_PHONES = new Set(["A", "I", "U", "E", "O"]);
const MORA_FINAL_PHONES = new Set(["a", "i", "u", "e", "o", "A", "I", "U", "E", "O", "N", "cl"]);

const SENTENCE_END_PATTERN = /[。．！？!?]+[」』）】〉》”’"')\]\s]*/g;
const RE_PHONE = /-([^+]+)\+/;
const RE_A1 = /\/A:([0-9-]+)\+/;
const RE_A2 = /\+(\d+)\+/;
const RE_A3 = /\+(\d+)\//;
const RE_F1 = /\/F:(\d+)_/;
const RE_E3 = /!(\d+)_/;

function readLabelNumber(pattern, label) {
  const match = pattern.exec(label);
  if (!match) return -50;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : -50;
}

/**
 * Divide el texto en frases respetando los signos de cierre japoneses y sin
 * romper decimales como `1.5`.
 */
export function splitJapaneseSentences(text) {
  const source = String(text ?? "");
  const sentences = [];
  let start = 0;

  for (const match of source.matchAll(SENTENCE_END_PATTERN)) {
    if (match[0] === ".") {
      const before = match.index > 0 ? source[match.index - 1] : "";
      const after =
        match.index + match[0].length < source.length ? source[match.index + match[0].length] : "";
      if (/\d/.test(before) && /\d/.test(after)) continue;
    }
    const sentence = source.slice(start, match.index + match[0].length).trim();
    if (sentence) sentences.push(sentence);
    start = match.index + match[0].length;
  }

  const tail = source.slice(start).trim();
  if (tail) sentences.push(tail);
  return sentences;
}

function pushCodepoints(target, text) {
  for (const char of text) {
    const codepoint = char.codePointAt(0);
    if (codepoint !== undefined) target.push(codepoint);
  }
}

/**
 * Convierte una lista de etiquetas full-context de OpenJTalk en codepoints de
 * fonemas IPA + prosodia Piper.
 */
export function phonemizeJapaneseLabels(labels) {
  const phones = [];
  if (!Array.isArray(labels)) return phones;
  const lastIndex = labels.length - 1;

  for (let index = 0; index < labels.length; index += 1) {
    const label = String(labels[index] ?? "");
    const match = RE_PHONE.exec(label);
    if (!match) continue;

    let phone = match[1];
    if (DEVOICED_PHONES.has(phone)) phone = phone.toLowerCase();

    if (phone === "sil") {
      if (index === lastIndex) {
        pushCodepoints(phones, readLabelNumber(RE_E3, label) === 1 ? "?" : ".");
      }
      continue;
    }

    if (phone === "pau") {
      pushCodepoints(phones, ",");
      continue;
    }

    const ipa = OPENJTALK_TO_IPA[phone];
    if (ipa === undefined) continue;
    pushCodepoints(phones, ipa);

    if (index >= lastIndex) continue;
    const a1 = readLabelNumber(RE_A1, label);
    const a2 = readLabelNumber(RE_A2, label);
    const a3 = readLabelNumber(RE_A3, label);
    const f1 = readLabelNumber(RE_F1, label);
    const nextA2 = readLabelNumber(RE_A2, labels[index + 1]);

    if (a3 === 1 && nextA2 === 1 && MORA_FINAL_PHONES.has(phone)) {
      pushCodepoints(phones, "#");
    } else if (a1 === 0 && nextA2 === a2 + 1 && a2 !== f1) {
      pushCodepoints(phones, "↓");
    } else if (a2 === 1 && nextA2 === 2) {
      pushCodepoints(phones, "↑");
    }
  }

  return phones;
}

/**
 * Adapta el glue ESM de wasm-bindgen a una función clásica aislada y devuelve
 * `init`, `Frontend` e `initSync`.
 */
export function prepareJapaneseGlue(source) {
  const transformed = String(source ?? "")
    .replace(/^\s*export\s+class\s+/m, "class ")
    .replace(/^\s*export\s+\{[^}]*\};?\s*$/m, "")
    .replaceAll("import.meta.url", "globalThis.location?.href || 'http://localhost/'");
  return `${transformed}\n; return { init: __wbg_init, Frontend };`;
}

const HTML_PREFIX_RE = /^\s*<(?:!doctype\s+html|html[\s>])/i;

function isHtmlResponse(response) {
  const contentType = String(response?.headers?.get?.("content-type") || "").toLowerCase();
  return contentType.includes("text/html");
}

function isHtmlBytes(bytes) {
  if (!bytes || bytes.byteLength === 0) return false;
  const prefix = new TextDecoder("utf-8").decode(
    bytes.subarray(0, Math.min(bytes.byteLength, 512)),
  );
  return HTML_PREFIX_RE.test(prefix);
}

function htmlAssetError(url) {
  return new Error(
    `El servidor devolvió HTML en lugar de un recurso del fonemizador japonés: ${url}. ` +
      "Comprueba que los archivos existan en tts-runtime/ja/ (npm run prepare:tts-assets).",
  );
}

async function fetchText(url, fetchImpl) {
  const response = await fetchImpl(url, { credentials: "same-origin" });
  if (!response.ok) {
    throw new Error(`No se pudo cargar el fonemizador japonés (${response.status}): ${url}`);
  }
  const text = await response.text();
  if (isHtmlResponse(response) || HTML_PREFIX_RE.test(text)) {
    throw htmlAssetError(url);
  }
  return text;
}

async function fetchBytes(url, fetchImpl) {
  const response = await fetchImpl(url, { credentials: "same-origin" });
  if (!response.ok) {
    const error = new Error(
      `No se pudo cargar el fonemizador japonés (${response.status}): ${url}`,
    );
    error.status = response.status;
    throw error;
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (isHtmlResponse(response) || isHtmlBytes(bytes)) {
    throw htmlAssetError(url);
  }
  return bytes;
}

function concatBuffers(parts) {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const bytes = new Uint8Array(total);
  const lengths = new Uint32Array(parts.length);
  let offset = 0;
  parts.forEach((part, index) => {
    bytes.set(part, offset);
    lengths[index] = part.byteLength;
    offset += part.byteLength;
  });
  return { bytes, lengths };
}

/**
 * Carga el frontal OpenJTalk WASM y su diccionario. El diccionario se descarga
 * comprimido (gzip) y se descomprime bajo demanda en el worker.
 */
export async function loadJapanesePhonemizer({
  baseUrl = new URL("ja/", globalThis.location?.href || "http://localhost/").href,
  fetchImpl = globalThis.fetch?.bind(globalThis),
  onProgress = null,
} = {}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("No hay fetch disponible para cargar el fonemizador japonés.");
  }
  const root = new URL(baseUrl).href;
  const assetUrl = (name) => new URL(name, root).href;

  onProgress?.({ stage: "download", message: "Cargando fonemizador japonés (WASM)…" });
  const [glueSource, wasmBytes, ...compressedParts] = await Promise.all([
    fetchText(assetUrl("frontend.js"), fetchImpl),
    fetchBytes(assetUrl("frontend_bg.wasm"), fetchImpl),
    ...JAPANESE_DICT_FILES.map((name) => fetchBytes(assetUrl(`${name}.gz`), fetchImpl)),
  ]);

  onProgress?.({ stage: "dictionary", message: "Preparando diccionario japonés…" });
  // Algunos servidores (p. ej. el servidor de desarrollo de Vite) añaden
  // `Content-Encoding: gzip` a los `.gz`, por lo que el navegador ya entrega
  // los bytes descomprimidos. En ese caso hay que usarlos tal cual.
  const parts = compressedParts.map((part) =>
    part.byteLength >= 2 && part[0] === 0x1f && part[1] === 0x8b ? gunzipSync(part) : part,
  );
  const { bytes, lengths } = concatBuffers(parts);

  const glue = new Function(prepareJapaneseGlue(glueSource))();
  await glue.init(wasmBytes);
  const frontend = new glue.Frontend(bytes, lengths);

  return {
    baseUrl: root,
    phonemize(text) {
      const sentences = splitJapaneseSentences(text);
      const result = [];
      for (const sentence of sentences) {
        const parsed = JSON.parse(frontend.analyze(sentence));
        const labels = Array.isArray(parsed) ? parsed[1] : [];
        const codepoints = phonemizeJapaneseLabels(labels);
        if (codepoints.length > 0) result.push(codepoints);
      }
      return result;
    },
    dispose() {
      try {
        frontend.free?.();
      } catch {
        // La instancia pudo haberse liberado ya.
      }
    },
  };
}
