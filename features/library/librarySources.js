/**
 * Acceso al sistema de archivos para la biblioteca:
 * enumeración recursiva de carpetas, permisos y resolución de rutas.
 */

import { isSupportedBookName, normalizeRelativePath } from "./libraryModel.js";
import { getLocale, t } from "../../shared/i18n/index.js";

const SKIPPED_DIRECTORIES = new Set([
  "node_modules",
  "__MACOSX",
  "$RECYCLE.BIN",
  "System Volume Information",
  "lost+found",
]);

export function shouldSkipEntry(name, { isDirectory = false } = {}) {
  const value = String(name || "");
  if (!value) return true;
  if (value.startsWith(".")) return true;
  if (value.startsWith("._")) return true;
  if (isDirectory && SKIPPED_DIRECTORIES.has(value)) return true;
  return false;
}

async function* iterateDirectory(directory) {
  if (typeof directory.entries === "function") {
    for await (const entry of directory.entries()) {
      if (Array.isArray(entry) && entry.length >= 2) {
        yield { name: entry[0], handle: entry[1] };
      } else if (entry && typeof entry === "object" && "handle" in entry) {
        yield { name: entry.name ?? entry.handle?.name, handle: entry.handle };
      }
    }
    return;
  }
  if (typeof directory.values === "function") {
    for await (const handle of directory.values()) {
      yield { name: handle?.name, handle };
    }
    return;
  }
  throw new Error(t("library.folderEnumerationError"));
}

/**
 * Recorre una carpeta (y subcarpetas) y devuelve los libros soportados.
 */
export async function collectDirectoryBookFiles(
  dirHandle,
  { maxDepth = 12, onFound = null, onError = null } = {},
) {
  const entries = [];

  async function walk(directory, prefix, depth) {
    if (depth > maxDepth) return;
    for await (const { name, handle } of iterateDirectory(directory)) {
      if (!handle) continue;
      if (handle.kind === "directory") {
        if (shouldSkipEntry(name, { isDirectory: true })) continue;
        await walk(handle, `${prefix}${name}/`, depth + 1);
        continue;
      }
      if (handle.kind !== "file") continue;
      if (shouldSkipEntry(name)) continue;
      if (!isSupportedBookName(name)) continue;

      const relativePath = normalizeRelativePath(`${prefix}${name}`);
      if (!relativePath) continue;
      try {
        const file = await handle.getFile();
        entries.push({ file, relativePath });
        onFound?.(entries.length);
      } catch (error) {
        if (onError) onError({ error, relativePath });
        else console.warn(t("library.folderReadFailed", { path: relativePath }), error);
      }
    }
  }

  await walk(dirHandle, "", 0);
  entries.sort((a, b) =>
    a.relativePath.localeCompare(b.relativePath, getLocale(), {
      numeric: true,
      sensitivity: "base",
    }),
  );
  return entries;
}

export function getFileListRootName(files) {
  const list = Array.from(files || []);
  const first = list.find((file) => file?.webkitRelativePath);
  if (!first) return "";
  return normalizeRelativePath(first.webkitRelativePath).split("/")[0] || "";
}

export function getRelativePathForFile(file, rootName = "") {
  const fromWebkit = normalizeRelativePath(file?.webkitRelativePath || "");
  if (fromWebkit) {
    const normalizedRoot = normalizeRelativePath(rootName);
    if (normalizedRoot && fromWebkit.startsWith(`${normalizedRoot}/`)) {
      return fromWebkit.slice(normalizedRoot.length + 1);
    }
    return fromWebkit;
  }
  return normalizeRelativePath(file?.name || "");
}

export async function queryReadPermission(handle) {
  if (!handle) return "denied";
  if (typeof handle.queryPermission !== "function") return "granted";
  try {
    return await handle.queryPermission({ mode: "read" });
  } catch {
    return "prompt";
  }
}

export async function ensureReadPermission(handle, { interactive = false } = {}) {
  const status = await queryReadPermission(handle);
  if (status === "granted") return true;
  if (!interactive || status === "denied") return false;
  if (typeof handle?.requestPermission !== "function") return false;
  try {
    return (await handle.requestPermission({ mode: "read" })) === "granted";
  } catch {
    return false;
  }
}

export async function isSameDirectoryHandle(first, second) {
  if (!first || !second) return false;
  if (first === second) return true;
  if (typeof first.isSameEntry === "function") {
    try {
      return await first.isSameEntry(second);
    } catch {
      return false;
    }
  }
  return first.name === second.name && first.kind === second.kind;
}

export async function resolveHandlePath(rootHandle, relativePath) {
  const segments = normalizeRelativePath(relativePath).split("/").filter(Boolean);
  if (!segments.length) throw new Error(t("library.emptyFilePath"));
  const fileName = segments.pop();
  let directory = rootHandle;
  for (const segment of segments) {
    if (typeof directory?.getDirectoryHandle !== "function") {
      throw new Error(t("library.folderNavigateError"));
    }
    directory = await directory.getDirectoryHandle(segment);
  }
  if (typeof directory?.getFileHandle !== "function") {
    throw new Error(t("library.folderOpenFileError"));
  }
  const fileHandle = await directory.getFileHandle(fileName);
  return fileHandle.getFile();
}

/**
 * Extrae sincrónicamente los elementos de un drop antes de que el navegador
 * invalide el DataTransfer (importante para getAsFileSystemHandle).
 */
export function captureDroppedItems(dataTransfer) {
  const items = dataTransfer?.items ? Array.from(dataTransfer.items) : [];
  const fileItems = items.filter((item) => item?.kind === "file");
  const handlePromises = fileItems.map((item) => {
    if (typeof item.getAsFileSystemHandle !== "function") return Promise.resolve(null);
    try {
      return Promise.resolve(item.getAsFileSystemHandle()).catch(() => null);
    } catch {
      return Promise.resolve(null);
    }
  });
  const files = dataTransfer?.files ? Array.from(dataTransfer.files) : [];
  return { handlePromises, files };
}

export function hasDraggedFiles(dataTransfer) {
  if (!dataTransfer) return false;
  const types = Array.from(dataTransfer.types || []);
  if (types.includes("Files")) return true;
  return Array.from(dataTransfer.items || []).some((item) => item?.kind === "file");
}
