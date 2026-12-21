import { createWriteStream, createReadStream } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUTPUT_DIR = path.join(ROOT, "public", "ocr-models");
const FORCE = process.argv.includes("--force");

// Exact ONNX weights from the model repository supplied by the project owner.
// Configs are the matching PaddlePaddle PP-OCRv5 model definitions.
const ASSETS = [
  {
    output: "detection-v5.tar",
    modelUrl: "https://huggingface.co/monkt/paddleocr-onnx/resolve/7b02d0a/detection/v5/det.onnx",
    configUrl:
      "https://huggingface.co/PaddlePaddle/PP-OCRv5_server_det_onnx/resolve/d00c607/inference.yml",
    expectedModelName: "PP-OCRv5_server_det",
    minArchiveBytes: 80 * 1024 * 1024,
  },
  {
    output: "latin-recognition-v5.tar",
    modelUrl:
      "https://huggingface.co/monkt/paddleocr-onnx/resolve/7b02d0a/languages/latin/rec.onnx",
    configUrl:
      "https://huggingface.co/PaddlePaddle/latin_PP-OCRv5_mobile_rec/resolve/" +
      "ab2cd5cc5fa6309be2e5acdfe66eca2c2c127d57/inference.yml",
    expectedModelName: "latin_PP-OCRv5_mobile_rec",
    minArchiveBytes: 6 * 1024 * 1024,
  },
];

function writeOctal(buffer, offset, length, value) {
  const encoded =
    Math.trunc(value)
      .toString(8)
      .padStart(length - 1, "0") + "\0";
  buffer.write(encoded, offset, length, "ascii");
}

function createTarHeader(name, size) {
  const header = Buffer.alloc(512);
  header.write(name, 0, 100, "utf8");
  writeOctal(header, 100, 8, 0o644);
  writeOctal(header, 108, 8, 0);
  writeOctal(header, 116, 8, 0);
  writeOctal(header, 124, 12, size);
  writeOctal(header, 136, 12, Math.floor(Date.now() / 1000));
  header.fill(0x20, 148, 156);
  header[156] = "0".charCodeAt(0);
  header.write("ustar\0", 257, 6, "ascii");
  header.write("00", 263, 2, "ascii");

  let checksum = 0;
  for (const byte of header) checksum += byte;
  const checksumText = checksum.toString(8).padStart(6, "0");
  header.write(`${checksumText}\0 `, 148, 8, "ascii");
  return header;
}

async function writeChunk(stream, chunk) {
  if (!stream.write(chunk)) await once(stream, "drain");
}

async function appendTarFile(stream, archiveName, sourcePath) {
  const fileInfo = await stat(sourcePath);
  await writeChunk(stream, createTarHeader(archiveName, fileInfo.size));

  for await (const chunk of createReadStream(sourcePath)) {
    await writeChunk(stream, chunk);
  }

  const remainder = fileInfo.size % 512;
  if (remainder) await writeChunk(stream, Buffer.alloc(512 - remainder));
}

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

async function prepareAsset(asset, tempDir) {
  const outputPath = path.join(OUTPUT_DIR, asset.output);
  if (!FORCE) {
    try {
      const existing = await stat(outputPath);
      if (existing.size >= asset.minArchiveBytes) {
        console.log(`✓ ${asset.output} ya existe (${(existing.size / 1024 / 1024).toFixed(1)} MB)`);
        return;
      }
    } catch {
      // No estaba descargado: se prepara debajo.
    }
  }

  const modelPath = path.join(tempDir, `${asset.output}.onnx`);
  const configPath = path.join(tempDir, `${asset.output}.yml`);
  console.log(`Descargando ${asset.output} desde monkt/paddleocr-onnx…`);
  const modelBytes = await download(asset.modelUrl, modelPath, { minBytes: 1024 });
  console.log(`Descargando configuración oficial ${asset.expectedModelName}…`);
  await download(asset.configUrl, configPath);
  const config = await readFile(configPath, "utf8");
  if (!config.includes(`model_name: ${asset.expectedModelName}`)) {
    throw new Error(`La configuración no corresponde al modelo ${asset.expectedModelName}.`);
  }

  const output = createWriteStream(outputPath);
  try {
    await appendTarFile(output, "inference.onnx", modelPath);
    await appendTarFile(output, "inference.yml", configPath);
    await writeChunk(output, Buffer.alloc(1024));
    const closed = once(output, "close");
    output.end();
    await closed;
  } catch (error) {
    output.destroy();
    await rm(outputPath, { force: true });
    throw error;
  }

  const archive = await stat(outputPath);
  console.log(
    `✓ ${asset.output}: ${(modelBytes / 1024 / 1024).toFixed(1)} MB ONNX → ` +
      `${(archive.size / 1024 / 1024).toFixed(1)} MB TAR`,
  );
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
  const tempDir = await mkdtemp(path.join(tmpdir(), "kreader-paddleocr-"));
  try {
    await copyOnnxRuntimeWasm();
    for (const asset of ASSETS) await prepareAsset(asset, tempDir);
    console.log(
      "\nPaddleOCR PP-OCRv5 listo. Inferencia y modelos locales; no se necesita servidor OCR.",
    );
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error("No se pudieron preparar los modelos PaddleOCR:", error);
  process.exitCode = 1;
});
