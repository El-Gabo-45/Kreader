/**
 * Descarga y manejo de archivos/tar para el script de preparación TTS.
 */

import { createWriteStream } from "node:fs";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";

const FORCE = process.argv.includes("--force");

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


export {
  assertInside,
  clearGeneratedDir,
  download,
  extractTar,
  getArchive,
  hasMinSize,
  listTar,
  runTar,
};
