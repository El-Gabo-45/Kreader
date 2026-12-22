import { createWriteStream } from "node:fs";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUTPUT_DIR = path.join(ROOT, "public", "ocr-models");
const FORCE = process.argv.includes("--force");
const PADDLE_MODEL_BASE =
  "https://paddle-model-ecology.bj.bcebos.com/paddlex/official_inference_model/paddle3.0.0/";

// Archivos oficiales de PP-OCRv5 (detección móvil + reconocimiento multilingüe).
// PP-OCRv5_mobile_rec soporta japonés, chino, inglés y alfabetos latinos.
const ASSETS = [
  {
    output: "detection-PP-OCRv5_mobile_det.tar",
    url: `${PADDLE_MODEL_BASE}PP-OCRv5_mobile_det_onnx_infer.tar`,
    expectedModelName: "PP-OCRv5_mobile_det",
    minArchiveBytes: 4 * 1024 * 1024,
  },
  {
    output: "recognition-PP-OCRv5_mobile_rec.tar",
    url: `${PADDLE_MODEL_BASE}PP-OCRv5_mobile_rec_onnx_infer.tar`,
    expectedModelName: "PP-OCRv5_mobile_rec",
    minArchiveBytes: 7 * 1024 * 1024,
  },
];

const OBSOLETE_MODELS = [
  "detection-v5.tar",
  "latin-recognition-v5.tar",
  "recognition-latin_PP-OCRv5_mobile_rec.tar",
];

async function download(url, destination, { minBytes = 64 } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(url, {
        redirect: "follow",
        headers: { "user-agent": "Kreader-PP-OCRv5-model-preparer" },
      });
      if (!response.ok || !response.body) {
        throw new Error(`Descarga fallida (${response.status}) para ${url}`);
      }
      await pipeline(Readable.fromWeb(response.body), createWriteStream(destination));
      const info = await stat(destination);
      if (info.size < minBytes) throw new Error(`Archivo inesperadamente pequeño: ${url}`);
      return info.size;
    } catch (error) {
      lastError = error;
      await rm(destination, { force: true });
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
    }
  }
  throw lastError;
}

function readTarString(bytes, start, length) {
  let output = "";
  for (let index = start; index < start + length; index += 1) {
    const value = bytes[index];
    if (value === 0) break;
    output += String.fromCharCode(value);
  }
  return output.replace(/\0.*$/, "").trim();
}

function readTarEntry(buffer, targetName) {
  let offset = 0;
  while (offset + 512 <= buffer.length) {
    let empty = true;
    for (let index = offset; index < offset + 512; index += 1) {
      if (buffer[index] !== 0) {
        empty = false;
        break;
      }
    }
    if (empty) break;

    const rawName = readTarString(buffer, offset, 100).replace(/^\.?\//, "");
    const size = Number.parseInt(readTarString(buffer, offset + 124, 12) || "0", 8);
    const type = buffer[offset + 156];
    const dataStart = offset + 512;
    if ((type === 48 || type === 0) && rawName && rawName.replace(/\/$/, "").endsWith(targetName)) {
      return buffer.subarray(dataStart, dataStart + size);
    }
    offset = dataStart + Math.ceil((size || 0) / 512) * 512;
  }
  return null;
}

function validateArchive(asset, buffer) {
  const modelEntry = readTarEntry(buffer, "inference.onnx");
  const configEntry = readTarEntry(buffer, "inference.yml");
  if (!modelEntry?.length || !configEntry?.length) {
    throw new Error(`${asset.output} no contiene inference.onnx e inference.yml.`);
  }
  const configText = Buffer.from(configEntry).toString("utf8");
  if (!configText.includes(`model_name: ${asset.expectedModelName}`)) {
    throw new Error(
      `La configuración de ${asset.output} no corresponde a ${asset.expectedModelName}.`,
    );
  }
  return modelEntry.length;
}

async function prepareAsset(asset) {
  const outputPath = path.join(OUTPUT_DIR, asset.output);
  if (!FORCE) {
    try {
      const existing = await stat(outputPath);
      if (existing.size >= asset.minArchiveBytes) {
        const buffer = await readFile(outputPath);
        validateArchive(asset, buffer);
        console.log(`✓ ${asset.output} ya existe (${(existing.size / 1024 / 1024).toFixed(1)} MB)`);
        return;
      }
    } catch {
      await rm(outputPath, { force: true });
    }
  }

  console.log(`Descargando ${asset.output} desde PaddlePaddle…`);
  await download(asset.url, outputPath, { minBytes: asset.minArchiveBytes });
  try {
    const buffer = await readFile(outputPath);
    const modelBytes = validateArchive(asset, buffer);
    const archive = await stat(outputPath);
    console.log(
      `✓ ${asset.output}: ${(modelBytes / 1024 / 1024).toFixed(1)} MB ONNX → ` +
        `${(archive.size / 1024 / 1024).toFixed(1)} MB TAR`,
    );
  } catch (error) {
    await rm(outputPath, { force: true });
    throw error;
  }
}

// PaddleOCR 0.4.2 incluye ONNX Runtime Web 1.24.3 en su worker. Usamos los
// mismos archivos para evitar incompatibilidades entre versiones y el CDN.
const ONNX_RUNTIME_VERSION = "1.24.3";
const ONNX_RUNTIME_BASE_URL = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ONNX_RUNTIME_VERSION}/dist/`;
const ONNX_RUNTIME_FILES = ["ort-wasm-simd-threaded.jsep.mjs", "ort-wasm-simd-threaded.jsep.wasm"];
const ONNX_RUNTIME_MARKER = ".ort-version";

async function copyOnnxRuntimeWasm() {
  const targetDir = path.join(ROOT, "public", "ocr-runtime");
  await mkdir(targetDir, { recursive: true });
  const markerPath = path.join(targetDir, ONNX_RUNTIME_MARKER);

  let currentVersion = "";
  try {
    currentVersion = (await readFile(markerPath, "utf8")).trim();
  } catch {
    // Sin marcador: se preparan los módulos.
  }

  let ready = currentVersion === ONNX_RUNTIME_VERSION;
  if (ready) {
    for (const file of ONNX_RUNTIME_FILES) {
      try {
        const info = await stat(path.join(targetDir, file));
        if (info.size < 1024) ready = false;
      } catch {
        ready = false;
      }
    }
  }

  if (!ready) {
    for (const name of await readdir(targetDir)) {
      if (name !== ".gitkeep")
        await rm(path.join(targetDir, name), { recursive: true, force: true });
    }
    for (const file of ONNX_RUNTIME_FILES) {
      console.log(`Descargando ONNX Runtime Web ${ONNX_RUNTIME_VERSION}: ${file}…`);
      await download(ONNX_RUNTIME_BASE_URL + file, path.join(targetDir, file), {
        minBytes: 1024,
      });
    }
    await writeFile(markerPath, `${ONNX_RUNTIME_VERSION}\n`);
  }

  console.log(
    `✓ ONNX Runtime Web ${ONNX_RUNTIME_VERSION}: ${ONNX_RUNTIME_FILES.length} módulos WASM/ES locales`,
  );
}

async function main() {
  await mkdir(OUTPUT_DIR, { recursive: true });
  for (const obsolete of OBSOLETE_MODELS) {
    await rm(path.join(OUTPUT_DIR, obsolete), { force: true });
  }
  await copyOnnxRuntimeWasm();
  for (const asset of ASSETS) await prepareAsset(asset);
  console.log(
    "\nPaddleOCR PP-OCRv5 listo. Inferencia y modelos locales; no se necesita servidor OCR.",
  );
}

main().catch((error) => {
  console.error("No se pudieron preparar los modelos PaddleOCR:", error);
  process.exitCode = 1;
});
