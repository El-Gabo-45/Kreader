import { createWriteStream } from "node:fs";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";

import { TTS_CATALOG, TTS_RUNTIME_VERSION } from "../features/tts/ttsCatalog.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC_DIR = path.join(ROOT, "public");
const RUNTIME_DIR = path.join(PUBLIC_DIR, "tts-runtime");
const MODELS_DIR = path.join(PUBLIC_DIR, "tts-models");
const CACHE_DIR = path.join(ROOT, "node_modules", ".cache", "kreader-tts");
const FORCE = process.argv.includes("--force");

const RUNTIME_ARCHIVE = `sherpa-onnx-wasm-simd-${TTS_RUNTIME_VERSION}-vits-piper-en_US-libritts_r-medium.tar.bz2`;
const RUNTIME_URL = `https://github.com/k2-fsa/sherpa-onnx/releases/download/v${TTS_RUNTIME_VERSION}/${RUNTIME_ARCHIVE}`;
const TTS_MODELS_URL = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/";
const RUNTIME_PATCH_REVISION = "1";
const RUNTIME_MARKER = ".runtime-version";
const VOICE_MARKER = ".voice-asset";
const HUGGINGFACE_VOICE_REVISION = "2";

const JAPANESE_PHONEMIZER_VERSION = "1";
const JAPANESE_PHONEMIZER_MARKER = ".ja-version";
const JAPANESE_ACCENT_VERSION = "0.1.8";
const JAPANESE_ACCENT_BASE_URL = `https://cdn.jsdelivr.net/npm/@yomiscript/ja-accent@${JAPANESE_ACCENT_VERSION}/wasm/pkg/`;
const JAPANESE_DICT_BASE_URL =
  "https://huggingface.co/receptron/yomiscript-ja-dict/resolve/main/jpreprocess-0.15.0/";

const JAPANESE_FILES = [
  {
    name: "frontend.js",
    url: `${JAPANESE_ACCENT_BASE_URL}frontend.js`,
    minBytes: 5_000,
  },
  {
    name: "frontend_bg.wasm",
    url: `${JAPANESE_ACCENT_BASE_URL}frontend_bg.wasm`,
    minBytes: 1_000_000,
  },
  {
    name: "metadata.json.gz",
    url: `${JAPANESE_DICT_BASE_URL}metadata.json.gz`,
    minBytes: 100,
  },
  {
    name: "char_def.bin.gz",
    url: `${JAPANESE_DICT_BASE_URL}char_def.bin.gz`,
    minBytes: 200,
  },
  {
    name: "matrix.mtx.gz",
    url: `${JAPANESE_DICT_BASE_URL}matrix.mtx.gz`,
    minBytes: 500_000,
  },
  {
    name: "dict.da.gz",
    url: `${JAPANESE_DICT_BASE_URL}dict.da.gz`,
    minBytes: 5_000_000,
  },
  {
    name: "dict.vals.gz",
    url: `${JAPANESE_DICT_BASE_URL}dict.vals.gz`,
    minBytes: 1_000_000,
  },
  {
    name: "dict.wordsidx.gz",
    url: `${JAPANESE_DICT_BASE_URL}dict.wordsidx.gz`,
    minBytes: 400_000,
  },
  {
    name: "dict.words.gz",
    url: `${JAPANESE_DICT_BASE_URL}dict.words.gz`,
    minBytes: 2_000_000,
  },
  {
    name: "unk.bin.gz",
    url: `${JAPANESE_DICT_BASE_URL}unk.bin.gz`,
    minBytes: 200,
  },
];

const RUNTIME_FILES = [
  { name: "sherpa-onnx-wasm-main-tts.js", minBytes: 50_000 },
  { name: "sherpa-onnx-wasm-main-tts.wasm", minBytes: 5_000_000 },
  { name: "sherpa-onnx-tts.js", minBytes: 10_000 },
  { name: "piper-phonemize/piper-phonemize-wasm-main.js", minBytes: 50_000 },
  { name: "piper-phonemize/piper-phonemize-wasm-main.wasm", minBytes: 100_000 },
  { name: "piper-phonemize/piper-phonemize-wasm-main.data", minBytes: 5_000_000 },
  { name: "piper-phonemize/piper-phonemize.js", minBytes: 1_000 },
];

const MIN_MODEL_BYTES = 1_000_000;
const MIN_TOKENS_BYTES = 100;

async function hasMinSize(filePath, minBytes) {
  try {
    const info = await stat(filePath);
    return info.isFile() && info.size >= minBytes;
  } catch {
    return false;
  }
}

async function download(url, destination, { minBytes = 64 } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const temporary = `${destination}.part-${process.pid}`;
    try {
      const response = await fetch(url, {
        redirect: "follow",
        headers: { "user-agent": "Kreader-TTS-assets-preparer" },
      });
      if (!response.ok || !response.body) {
        throw new Error(`Descarga fallida (${response.status}) para ${url}`);
      }
      await pipeline(Readable.fromWeb(response.body), createWriteStream(temporary));
      const info = await stat(temporary);
      if (info.size < minBytes) {
        throw new Error(`Archivo inesperadamente pequeño (${info.size} bytes): ${url}`);
      }
      await rename(temporary, destination);
      return info.size;
    } catch (error) {
      lastError = error;
      await rm(temporary, { force: true });
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
    }
  }
  throw lastError;
}

async function getArchive(url, cacheFile, { minBytes }) {
  if (!FORCE && (await hasMinSize(cacheFile, minBytes))) {
    return cacheFile;
  }
  console.log(`Descargando ${path.basename(cacheFile)}…`);
  const size = await download(url, cacheFile, { minBytes });
  console.log(`  ${path.basename(cacheFile)}: ${(size / 1024 / 1024).toFixed(1)} MB`);
  return cacheFile;
}

function runTar(args) {
  const result = spawnSync("tar", args, {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) {
    throw new Error(`No se pudo ejecutar «tar»: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`«tar» falló al procesar el archivo: ${result.stderr || result.stdout}`);
  }
  return result.stdout || "";
}

function listTar(archive) {
  return runTar(["-tjf", archive])
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function extractTar(archive, destination, entries = []) {
  runTar(["-xjf", archive, "-C", destination, ...entries]);
}

function assertInside(baseDir, relativePath) {
  const resolved = path.resolve(baseDir, relativePath);
  const base = path.resolve(baseDir);
  if (resolved !== base && !resolved.startsWith(`${base}${path.sep}`)) {
    throw new Error(`Ruta sospechosa dentro del archivo: ${relativePath}`);
  }
  return resolved;
}

async function clearGeneratedDir(dir, preserve = []) {
  await mkdir(dir, { recursive: true });
  for (const name of await readdir(dir)) {
    if (name === ".gitkeep" || preserve.includes(name)) continue;
    await rm(path.join(dir, name), { recursive: true, force: true });
  }
}

/**
 * El glue oficial de sherpa-onnx v2.0.4 precarga un modelo de ejemplo de
 * ~75 MB incluido en el bundle. Kreader pasa los archivos de la voz por FS
 * virtual, así que se elimina ese bloque de precarga del script servido.
 */
export function stripPreload(source) {
  const startMarker = 'if(!Module["expectedDataFileDownloads"])';
  const endMarker = "var arguments_=[];";
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  if (start < 0 || end < 0 || end <= start) {
    throw new Error(
      "El runtime de sherpa-onnx cambió y no se encontró el bloque de precarga esperado.",
    );
  }
  const patched = source.slice(0, start) + source.slice(end);
  if (patched.includes("sherpa-onnx-wasm-main-tts.data")) {
    throw new Error("El runtime parcheado aún referencia el archivo .data de ejemplo.");
  }
  return patched;
}

async function findBundleDir(tmpDir) {
  const entries = await readdir(tmpDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const candidate = path.join(tmpDir, entry.name);
    if (await hasMinSize(path.join(candidate, "sherpa-onnx-wasm-main-tts.js"), 1_000)) {
      return candidate;
    }
  }
  throw new Error("El archivo del runtime no contiene la carpeta de sherpa-onnx esperada.");
}

async function prepareRuntime() {
  await mkdir(RUNTIME_DIR, { recursive: true });
  await mkdir(CACHE_DIR, { recursive: true });
  const markerPath = path.join(RUNTIME_DIR, RUNTIME_MARKER);
  const expectedMarker = `${TTS_RUNTIME_VERSION}:${RUNTIME_PATCH_REVISION}`;

  if (!FORCE) {
    try {
      const current = (await readFile(markerPath, "utf8")).trim();
      if (current === expectedMarker) {
        let ready = true;
        for (const file of RUNTIME_FILES) {
          if (!(await hasMinSize(path.join(RUNTIME_DIR, file.name), file.minBytes))) {
            ready = false;
            break;
          }
        }
        if (ready) {
          console.log(`✓ Runtime TTS sherpa-onnx ${TTS_RUNTIME_VERSION} ya preparado`);
          return;
        }
      }
    } catch {
      // Sin marcador: se prepara desde cero.
    }
  }

  const archive = await getArchive(RUNTIME_URL, path.join(CACHE_DIR, RUNTIME_ARCHIVE), {
    minBytes: 20 * 1024 * 1024,
  });
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "kreader-tts-runtime-"));
  try {
    extractTar(archive, tmpDir);
    const bundleDir = await findBundleDir(tmpDir);
    const glueSource = await readFile(path.join(bundleDir, "sherpa-onnx-wasm-main-tts.js"), "utf8");
    const patchedGlue = stripPreload(glueSource);

    await clearGeneratedDir(RUNTIME_DIR, ["ja"]);
    await writeFile(path.join(RUNTIME_DIR, "sherpa-onnx-wasm-main-tts.js"), patchedGlue);
    const copies = [
      "sherpa-onnx-wasm-main-tts.wasm",
      "sherpa-onnx-tts.js",
      "piper-phonemize/piper-phonemize-wasm-main.js",
      "piper-phonemize/piper-phonemize-wasm-main.wasm",
      "piper-phonemize/piper-phonemize-wasm-main.data",
      "piper-phonemize/piper-phonemize.js",
    ];
    for (const relative of copies) {
      const source = path.join(bundleDir, relative);
      const destination = path.join(RUNTIME_DIR, relative);
      if (!(await hasMinSize(source, 1_000))) {
        throw new Error(`Falta un archivo en el bundle de sherpa-onnx: ${relative}`);
      }
      await mkdir(path.dirname(destination), { recursive: true });
      await copyFile(source, destination);
    }
    await writeFile(markerPath, `${expectedMarker}\n`);

    for (const file of RUNTIME_FILES) {
      if (!(await hasMinSize(path.join(RUNTIME_DIR, file.name), file.minBytes))) {
        throw new Error(`El archivo preparado no es válido: ${file.name}`);
      }
    }
    console.log(
      `✓ Runtime TTS sherpa-onnx ${TTS_RUNTIME_VERSION} (+ piper-phonemize) en public/tts-runtime/`,
    );
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
}

async function prepareJapanesePhonemizer() {
  const dir = path.join(RUNTIME_DIR, "ja");
  await mkdir(dir, { recursive: true });
  const markerPath = path.join(dir, JAPANESE_PHONEMIZER_MARKER);

  if (!FORCE) {
    try {
      const marker = (await readFile(markerPath, "utf8")).trim();
      if (marker === JAPANESE_PHONEMIZER_VERSION) {
        let ready = true;
        for (const file of JAPANESE_FILES) {
          if (!(await hasMinSize(path.join(dir, file.name), file.minBytes))) {
            ready = false;
            break;
          }
        }
        if (ready) {
          console.log("✓ Fonemizador japonés (OpenJTalk WASM + diccionario) ya preparado");
          return;
        }
      }
    } catch {
      // Sin marcador o incompleto: se prepara.
    }
  }

  for (const file of JAPANESE_FILES) {
    const destination = path.join(dir, file.name);
    if (!FORCE && (await hasMinSize(destination, file.minBytes))) continue;
    console.log(`Descargando ${file.name}…`);
    const size = await download(file.url, destination, { minBytes: file.minBytes });
    console.log(`  ${file.name}: ${(size / 1024 / 1024).toFixed(1)} MB`);
  }

  for (const file of JAPANESE_FILES) {
    if (!(await hasMinSize(path.join(dir, file.name), file.minBytes))) {
      throw new Error(`El archivo del fonemizador japonés no es válido: ${file.name}`);
    }
  }
  await writeFile(markerPath, `${JAPANESE_PHONEMIZER_VERSION}\n`);
  console.log("✓ Fonemizador japonés (OpenJTalk WASM + diccionario) en public/tts-runtime/ja/");
}

export function tokensFromPhonemeIdMap(configJson) {
  const map = configJson?.phoneme_id_map;
  if (!map || typeof map !== "object") {
    throw new Error("El archivo de configuración no contiene phoneme_id_map.");
  }
  const entries = [];
  for (const [token, value] of Object.entries(map)) {
    // El frontal Piper de sherpa-onnx lee un símbolo (codepoint) por línea;
    // las entradas multi-carácter de phoneme_id_map (p. ej. diptongos) no
    // pertenecen a tokens.txt y hacen abortar la carga del modelo.
    if (Array.from(token).length !== 1) continue;
    const id = Array.isArray(value) ? Number(value[0]) : Number(value);
    if (!Number.isInteger(id) || id < 0) continue;
    entries.push({ token, id });
  }
  entries.sort((a, b) => a.id - b.id);
  return entries.map((entry) => `${entry.token} ${entry.id}`).join("\n") + "\n";
}

function encodeVarint(value) {
  let remaining = Number(value);
  if (!Number.isFinite(remaining) || remaining < 0) {
    throw new Error(`Varint no válido: ${value}`);
  }
  const bytes = [];
  do {
    let byte = remaining % 128;
    remaining = Math.floor(remaining / 128);
    if (remaining > 0) byte |= 0x80;
    bytes.push(byte);
  } while (remaining > 0);
  return Uint8Array.from(bytes);
}

function readVarint(bytes, start) {
  let result = 0;
  let multiplier = 1;
  let offset = start;
  while (offset < bytes.length) {
    const byte = bytes[offset];
    offset += 1;
    result += (byte & 0x7f) * multiplier;
    if ((byte & 0x80) === 0) return { value: result, next: offset };
    multiplier *= 128;
    if (multiplier > 2 ** 56) break;
  }
  throw new Error("Protobuf ONNX truncado: varint incompleto.");
}

function concatBytes(parts) {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const result = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.byteLength;
  }
  return result;
}

function encodeMetadataEntry(key, value) {
  const encoder = new TextEncoder();
  const keyBytes = encoder.encode(String(key));
  const valueBytes = encoder.encode(String(value));
  const body = concatBytes([
    encodeVarint((1 << 3) | 2),
    encodeVarint(keyBytes.byteLength),
    keyBytes,
    encodeVarint((2 << 3) | 2),
    encodeVarint(valueBytes.byteLength),
    valueBytes,
  ]);
  return concatBytes([encodeVarint((14 << 3) | 2), encodeVarint(body.byteLength), body]);
}

function decodeMetadataEntry(bytes) {
  const decoder = new TextDecoder("utf-8");
  let key = "";
  let value = "";
  let offset = 0;
  while (offset < bytes.length) {
    const tag = readVarint(bytes, offset);
    offset = tag.next;
    const field = Math.floor(tag.value / 8);
    const wire = tag.value & 7;
    if (wire === 2) {
      const len = readVarint(bytes, offset);
      const end = len.next + len.value;
      if (end > bytes.length) throw new Error("Protobuf ONNX truncado en metadata_props.");
      const text = decoder.decode(bytes.subarray(len.next, end));
      if (field === 1) key = text;
      else if (field === 2) value = text;
      offset = end;
    } else if (wire === 0) {
      offset = readVarint(bytes, offset).next;
    } else if (wire === 1) {
      offset += 8;
    } else if (wire === 5) {
      offset += 4;
    } else {
      throw new Error(`Wire type no soportado en metadata_props: ${wire}`);
    }
  }
  return { key, value };
}

function parseOnnxModelMetadata(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const preserved = [];
  const metadata = {};
  let offset = 0;
  while (offset < bytes.length) {
    const fieldStart = offset;
    const tag = readVarint(bytes, offset);
    offset = tag.next;
    const field = Math.floor(tag.value / 8);
    const wire = tag.value & 7;
    if (wire === 0) {
      offset = readVarint(bytes, offset).next;
    } else if (wire === 1) {
      offset += 8;
    } else if (wire === 2) {
      const len = readVarint(bytes, offset);
      const dataStart = len.next;
      const dataEnd = dataStart + len.value;
      if (dataEnd > bytes.length) throw new Error("Protobuf ONNX truncado.");
      if (field === 14) {
        const entry = decodeMetadataEntry(bytes.subarray(dataStart, dataEnd));
        if (entry.key) metadata[entry.key] = entry.value;
      }
      offset = dataEnd;
    } else if (wire === 5) {
      offset += 4;
    } else {
      throw new Error(`Wire type de protobuf no soportado: ${wire}`);
    }
    if (offset > bytes.length) throw new Error("Protobuf ONNX truncado.");
    if (field !== 14) preserved.push(bytes.subarray(fieldStart, offset));
  }
  return { preserved, metadata };
}

export function readOnnxMetadata(input) {
  return { ...parseOnnxModelMetadata(input).metadata };
}

/**
 * Añade/actualiza `metadata_props` (campo 14 de ModelProto) sin tocar el grafo
 * ONNX. Los modelos Piper de HuggingFace no traen la metadata que sherpa-onnx
 * exige (`sample_rate`, `n_speakers`, `language`, `comment=piper`).
 */
export function injectOnnxMetadata(input, metadata) {
  const { preserved, metadata: existing } = parseOnnxModelMetadata(input);
  const merged = new Map(Object.entries(existing));
  for (const [key, value] of Object.entries(metadata || {})) {
    if (value === undefined || value === null) continue;
    merged.set(String(key), String(value));
  }
  const chunks = [...preserved];
  for (const [key, value] of merged) {
    chunks.push(encodeMetadataEntry(key, value));
  }
  return concatBytes(chunks);
}

function metadataForPiperVoice(voice, configJson) {
  const sampleRate = Number(configJson?.audio?.sample_rate || voice.sampleRate) || 22050;
  const numSpeakers = Math.max(1, Number(configJson?.num_speakers || voice.speakers || 1) || 1);
  return {
    model_type: "vits",
    comment: "piper",
    language: configJson?.language?.name_english || voice.language || "",
    voice: voice.phonemeVoice || voice.language || "",
    has_espeak: "1",
    n_speakers: String(numSpeakers),
    sample_rate: String(sampleRate),
    add_blank: "0",
  };
}

async function prepareVoiceFromHuggingFace(voice) {
  const modelPath = path.join(PUBLIC_DIR, voice.modelPath);
  const tokensPath = path.join(PUBLIC_DIR, voice.tokensPath);
  const outputDir = path.dirname(modelPath);
  const modelsRoot = path.resolve(MODELS_DIR);
  if (path.dirname(tokensPath) !== outputDir || !outputDir.startsWith(`${modelsRoot}${path.sep}`)) {
    throw new Error(`Rutas de voz no válidas en el catálogo: ${voice.id}`);
  }
  await mkdir(MODELS_DIR, { recursive: true });
  await mkdir(outputDir, { recursive: true });
  const markerPath = path.join(outputDir, VOICE_MARKER);
  const hfMarker = `hf:${voice.id}:${HUGGINGFACE_VOICE_REVISION}`;

  if (!FORCE) {
    try {
      const marker = (await readFile(markerPath, "utf8")).trim();
      if (
        marker === hfMarker &&
        (await hasMinSize(modelPath, MIN_MODEL_BYTES)) &&
        (await hasMinSize(tokensPath, MIN_TOKENS_BYTES))
      ) {
        console.log(`✓ Voz ${voice.id} ya preparada`);
        return;
      }
    } catch {
      // Sin marcador: se prepara la voz.
    }
  }

  const modelReady = !FORCE && (await hasMinSize(modelPath, MIN_MODEL_BYTES));
  if (!modelReady) {
    console.log(`Descargando modelo de ${voice.id} desde HuggingFace…`);
    await download(voice.hfModelUrl, modelPath, { minBytes: MIN_MODEL_BYTES });
  } else {
    console.log(`Reutilizando modelo local de ${voice.id} (metadata ONNX)…`);
  }

  const configTmp = path.join(outputDir, ".config-tmp.json");
  console.log(`Descargando configuración de ${voice.id} desde HuggingFace…`);
  await download(voice.hfConfigUrl, configTmp, { minBytes: 100 });
  const configJson = JSON.parse(await readFile(configTmp, "utf8"));
  await rm(configTmp, { force: true });

  const tokensText = tokensFromPhonemeIdMap(configJson);
  await writeFile(tokensPath, tokensText);

  const metadata = metadataForPiperVoice(voice, configJson);
  const original = await readFile(modelPath);
  const patched = injectOnnxMetadata(original, metadata);
  const metaTmp = `${modelPath}.meta-tmp-${process.pid}`;
  try {
    await writeFile(metaTmp, patched);
    await rename(metaTmp, modelPath);
  } finally {
    await rm(metaTmp, { force: true });
  }

  const verify = readOnnxMetadata(patched);
  for (const [key, value] of Object.entries(metadata)) {
    if (verify[key] !== value) {
      throw new Error(`No se pudo escribir la metadata ONNX «${key}» en ${voice.id}.`);
    }
  }

  await writeFile(markerPath, `${hfMarker}\n`);
  const modelMB = ((await stat(modelPath)).size / 1024 / 1024).toFixed(1);
  console.log(`✓ Voz ${voice.id}: model.onnx (${modelMB} MB, metadata ONNX) + tokens.txt`);
}

async function prepareVoice(voice) {
  if (voice.source === "huggingface") {
    await prepareVoiceFromHuggingFace(voice);
    return;
  }

  const modelPath = path.join(PUBLIC_DIR, voice.modelPath);
  const tokensPath = path.join(PUBLIC_DIR, voice.tokensPath);
  const outputDir = path.dirname(modelPath);
  const modelsRoot = path.resolve(MODELS_DIR);
  if (path.dirname(tokensPath) !== outputDir || !outputDir.startsWith(`${modelsRoot}${path.sep}`)) {
    throw new Error(`Rutas de voz no válidas en el catálogo: ${voice.id}`);
  }
  await mkdir(MODELS_DIR, { recursive: true });
  const markerPath = path.join(outputDir, VOICE_MARKER);

  if (!FORCE) {
    try {
      const marker = (await readFile(markerPath, "utf8")).trim();
      if (
        marker === voice.releaseAsset &&
        (await hasMinSize(modelPath, MIN_MODEL_BYTES)) &&
        (await hasMinSize(tokensPath, MIN_TOKENS_BYTES))
      ) {
        console.log(`✓ Voz ${voice.id} ya preparada`);
        return;
      }
    } catch {
      // Sin marcador: se prepara la voz.
    }
  }

  const archive = await getArchive(
    `${TTS_MODELS_URL}${voice.releaseAsset}`,
    path.join(CACHE_DIR, voice.releaseAsset),
    { minBytes: 1024 * 1024 },
  );

  const entries = listTar(archive);
  const modelEntry = entries.find((name) => /\.onnx$/i.test(name));
  const tokensEntry = entries.find((name) => /(?:^|\/)tokens\.txt$/i.test(name));
  if (!modelEntry || !tokensEntry) {
    throw new Error(
      `El archivo de ${voice.id} no contiene un modelo .onnx y tokens.txt: ${voice.releaseAsset}`,
    );
  }

  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "kreader-tts-voice-"));
  try {
    assertInside(tmpDir, modelEntry);
    assertInside(tmpDir, tokensEntry);
    extractTar(archive, tmpDir, [modelEntry, tokensEntry]);
    const extractedModel = path.join(tmpDir, modelEntry);
    const extractedTokens = path.join(tmpDir, tokensEntry);
    if (!(await hasMinSize(extractedModel, MIN_MODEL_BYTES))) {
      throw new Error(`El modelo ONNX extraído de ${voice.id} no es válido.`);
    }
    if (!(await hasMinSize(extractedTokens, MIN_TOKENS_BYTES))) {
      throw new Error(`El archivo tokens.txt extraído de ${voice.id} no es válido.`);
    }

    await rm(outputDir, { recursive: true, force: true });
    await mkdir(outputDir, { recursive: true });
    await copyFile(extractedModel, modelPath);
    await copyFile(extractedTokens, tokensPath);
    await writeFile(markerPath, `${voice.releaseAsset}\n`);
    const modelMB = ((await stat(modelPath)).size / 1024 / 1024).toFixed(1);
    console.log(`✓ Voz ${voice.id}: model.onnx (${modelMB} MB) + tokens.txt`);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
}

function requestedVoiceIds() {
  const ids = new Set();
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith("--voice=")) {
      const value = arg.slice("--voice=".length).trim();
      if (value) ids.add(value);
    }
  }
  return ids;
}

async function shouldPrepareVoice(voice, explicitIds) {
  if (process.argv.includes("--all-voices")) return true;
  if (explicitIds.size > 0) return explicitIds.has(voice.id);
  // Por defecto no descarga voces nuevas: solo mantiene las ya preparadas.
  const modelPath = path.join(PUBLIC_DIR, voice.modelPath);
  const tokensPath = path.join(PUBLIC_DIR, voice.tokensPath);
  return (
    (await hasMinSize(modelPath, MIN_MODEL_BYTES)) &&
    (await hasMinSize(tokensPath, MIN_TOKENS_BYTES))
  );
}

async function main() {
  await prepareRuntime();
  await prepareJapanesePhonemizer();
  const explicitIds = requestedVoiceIds();
  let prepared = 0;
  for (const voice of TTS_CATALOG) {
    if (!(await shouldPrepareVoice(voice, explicitIds))) continue;
    await prepareVoice(voice);
    prepared += 1;
  }
  if (prepared === 0) {
    console.log(
      "\nRuntime TTS listo. No se descargaron voces nuevas (usa --all-voices o --voice=<id> para preparar voces).",
    );
  } else {
    console.log(
      `\nRuntime TTS listo. Voces preparadas: ${prepared}. El navegador solo descarga la voz elegida.`,
    );
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error("No se pudieron preparar los recursos TTS:", error);
    process.exitCode = 1;
  });
}
