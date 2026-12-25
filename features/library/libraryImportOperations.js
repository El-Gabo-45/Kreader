/**
 * Operaciones de inventario de la biblioteca: inspección, persistencia de
 * libros, escaneo de carpetas e importación de archivos.
 */

import { getLocale, t } from "../../shared/i18n/index.js";
import {
  cleanDisplayText,
  extractBookMetadata,
  getDocTypeForFormat,
  getFormatForFileName,
  getMimeTypeForFormat,
  isSupportedBookName,
  makeBookId,
  normalizeRelativePath,
} from "./libraryModel.js";
import {
  ensureReadPermission,
  getFileListRootName,
  getRelativePathForFile,
  isSameDirectoryHandle,
  queryReadPermission,
  resolveHandlePath,
} from "./librarySources.js";
import { LibraryError, toStorableBlob } from "./libraryEntryUtils.js";

export function createLibraryImportOperations({
  store,
  inspectBook,
  getInspectOptions,
  collectDirectoryFiles,
  queryPermission,
  ensurePermission,
  resolveFile,
  sameDirectory,
  now,
  createId,
}) {
  function resolveInspectOptions() {
    if (typeof getInspectOptions !== "function") return {};
    try {
      const value = getInspectOptions();
      if (!value || typeof value !== "object") return {};
      const options = {};
      const fontSize = Number(value.fontSize);
      if (Number.isFinite(fontSize) && fontSize > 0) options.fontSize = fontSize;
      if (value.measureLayout && typeof value.measureLayout === "object") {
        const width = Number(value.measureLayout.width);
        const height = Number(value.measureLayout.height);
        if (width > 0 && height > 0) options.measureLayout = { width, height };
      }
      return options;
    } catch {
      return {};
    }
  }

  async function inspectSafely(file) {
    const format = getFormatForFileName(file.name);
    try {
      const result = await inspectBook(file, {
        format,
        docType: getDocTypeForFormat(format),
        fileName: file.name,
        ...resolveInspectOptions(),
      });
      return result && typeof result === "object" ? result : {};
    } catch (error) {
      return {
        ...extractBookMetadata(null, { fileName: file.name }),
        totalPages: null,
        coverBlob: null,
        coverFailed: true,
        error,
      };
    }
  }

  async function persistInspectedBook({ source, file, relativePath, existing, inspected }) {
    const timestamp = now();
    const format = getFormatForFileName(file.name);
    const docType = getDocTypeForFormat(format);
    const failed = Boolean(inspected?.error);
    const id = makeBookId(source.id, relativePath);
    const fallbackTitle = extractBookMetadata(null, { fileName: file.name }).title;

    const title =
      cleanDisplayText(
        failed && existing ? existing.title : inspected?.title || existing?.title || fallbackTitle,
      ) || fallbackTitle;
    const author = cleanDisplayText(
      failed && existing ? existing.author : (inspected?.author ?? existing?.author ?? ""),
    );

    let totalPages = null;
    if (Number.isFinite(inspected?.totalPages) && inspected.totalPages > 0) {
      totalPages = Math.round(inspected.totalPages);
    } else if (failed || totalPages == null) {
      totalPages = existing?.totalPages ?? null;
    }

    let coverUpdatedAt = existing?.coverUpdatedAt ?? null;
    if (inspected?.coverBlob) {
      await store.putCover(id, inspected.coverBlob);
      coverUpdatedAt = timestamp;
    } else if (!failed && !inspected?.coverFailed) {
      if (existing?.coverUpdatedAt) await store.deleteCover(id);
      coverUpdatedAt = null;
    }

    const book = {
      id,
      sourceId: source.id,
      relativePath,
      fileName: file.name,
      fileSize: Number(file.size) || 0,
      lastModified: Number(file.lastModified) || 0,
      format,
      docType,
      title,
      author,
      totalPages,
      favorite: Boolean(existing?.favorite),
      collectionIds: Array.isArray(existing?.collectionIds) ? [...existing.collectionIds] : [],
      addedAt: existing?.addedAt ?? timestamp,
      updatedAt: timestamp,
      inspectedAt: timestamp,
      coverUpdatedAt,
      lastOpenedAt: existing?.lastOpenedAt ?? null,
    };
    await store.putBook(book);
    return book;
  }

  async function deleteBookCascade(bookId) {
    await store.deleteBook(bookId);
    await store.deleteCover(bookId);
    await store.deleteStoredFile(bookId);
  }

  async function scanSource(source, { interactivePermission = false, onProgress } = {}) {
    if (!source?.id) throw new LibraryError("invalid", t("library.invalidSource"));

    if (source.kind !== "directory") {
      const updated = { ...source, permission: "granted", lastScanAt: now() };
      await store.putSource(updated);
      return {
        source: updated,
        added: 0,
        updated: 0,
        removed: 0,
        skipped: 0,
        needsPermission: false,
      };
    }

    const permitted = await ensurePermission(source.handle, {
      interactive: interactivePermission,
    });
    if (!permitted) {
      const pending = await queryPermission(source.handle);
      const updated = {
        ...source,
        permission: pending === "granted" ? "prompt" : pending || "prompt",
      };
      await store.putSource(updated);
      return {
        source: updated,
        added: 0,
        updated: 0,
        removed: 0,
        skipped: 0,
        needsPermission: true,
      };
    }

    onProgress?.({ phase: "discover", sourceId: source.id, sourceName: source.name, count: 0 });
    let entries;
    try {
      entries = await collectDirectoryFiles(source.handle, {
        onFound: (count) =>
          onProgress?.({
            phase: "discover",
            sourceId: source.id,
            sourceName: source.name,
            count,
          }),
      });
    } catch (error) {
      if (error?.name === "NotAllowedError") {
        const updated = { ...source, permission: "prompt" };
        await store.putSource(updated);
        return {
          source: updated,
          added: 0,
          updated: 0,
          removed: 0,
          skipped: 0,
          needsPermission: true,
        };
      }
      throw error;
    }

    const list = Array.isArray(entries) ? entries : [];
    const existingBooks = (await store.getAllBooks()).filter((book) => book.sourceId === source.id);
    const existingById = new Map(existingBooks.map((book) => [book.id, book]));
    const seenPaths = new Set();
    let added = 0;
    let updatedCount = 0;
    let skipped = 0;

    for (let index = 0; index < list.length; index += 1) {
      const entry = list[index];
      const file = entry.file;
      const relativePath = normalizeRelativePath(entry.relativePath || file.name);
      if (!relativePath) continue;
      const bookId = makeBookId(source.id, relativePath);
      const existing = existingById.get(bookId) || null;
      seenPaths.add(relativePath);

      const size = Number(file.size) || 0;
      const lastModified = Number(file.lastModified) || 0;
      const unchanged =
        existing &&
        existing.fileSize === size &&
        existing.lastModified === lastModified &&
        existing.inspectedAt != null;

      if (unchanged) {
        skipped += 1;
        onProgress?.({
          phase: "inspect",
          sourceId: source.id,
          sourceName: source.name,
          current: index + 1,
          total: list.length,
          relativePath,
          book: existing,
          added,
          updated: updatedCount,
          skipped,
        });
        continue;
      }

      const inspected = await inspectSafely(file);
      const book = await persistInspectedBook({
        source,
        file,
        relativePath,
        existing,
        inspected,
      });
      existingById.set(bookId, book);
      if (existing) updatedCount += 1;
      else added += 1;
      onProgress?.({
        phase: "inspect",
        sourceId: source.id,
        sourceName: source.name,
        current: index + 1,
        total: list.length,
        relativePath,
        book,
        added,
        updated: updatedCount,
        skipped,
      });
    }

    let removed = 0;
    for (const oldBook of existingBooks) {
      if (!seenPaths.has(oldBook.relativePath)) {
        await deleteBookCascade(oldBook.id);
        removed += 1;
      }
    }

    const updated = {
      ...source,
      permission: "granted",
      lastScanAt: now(),
      bookCount: seenPaths.size,
    };
    await store.putSource(updated);
    return {
      source: updated,
      added,
      updated: updatedCount,
      removed,
      skipped,
      needsPermission: false,
    };
  }

  async function addDirectoryHandle(handle, { interactivePermission = true, onProgress } = {}) {
    if (!handle || handle.kind !== "directory") {
      throw new LibraryError("invalid", t("library.selectValidFolder"));
    }
    const permitted = await ensurePermission(handle, { interactive: interactivePermission });
    if (!permitted) {
      throw new LibraryError(
        "permission",
        t("library.permissionDenied", { name: handle.name || t("library.folderDefaultLower") }),
      );
    }
    const sources = await store.getAllSources();
    let source = null;
    for (const candidate of sources) {
      if (candidate.kind !== "directory" || !candidate.handle) continue;
      if (await sameDirectory(handle, candidate.handle)) {
        source = candidate;
        break;
      }
    }
    if (source) {
      source = {
        ...source,
        handle,
        name: handle.name || source.name,
        permission: "granted",
      };
    } else {
      source = {
        id: await createId("src"),
        kind: "directory",
        name: handle.name || t("library.folderDefaultCap"),
        handle,
        addedAt: now(),
        lastScanAt: null,
        permission: "granted",
      };
    }
    await store.putSource(source);
    return scanSource(source, { interactivePermission: false, onProgress });
  }

  async function importFiles(
    fileList,
    { sourceId = null, sourceName = "", createSource = false, rootName = "", onProgress } = {},
  ) {
    const allFiles = Array.from(fileList || []).filter(Boolean);
    const files = allFiles.filter((file) => isSupportedBookName(file.name));
    const ignored = allFiles.length - files.length;
    if (!files.length) {
      return { source: null, added: 0, updated: 0, skipped: 0, ignored };
    }

    const effectiveRoot = normalizeRelativePath(rootName || getFileListRootName(allFiles));
    const sources = await store.getAllSources();
    let source = null;
    if (sourceId) source = sources.find((item) => item.id === sourceId) || null;
    if (!source && createSource && effectiveRoot) {
      source =
        sources.find((item) => item.kind === "files" && item.name === effectiveRoot) || null;
    }
    if (!source) {
      source = {
        id: sourceId || (await createId("src")),
        kind: "files",
        name: effectiveRoot || sourceName || t("library.localFiles"),
        addedAt: now(),
        lastScanAt: null,
        permission: "granted",
      };
    }
    await store.putSource(source);

    const existingBooks = (await store.getAllBooks()).filter(
      (book) => book.sourceId === source.id,
    );
    const existingById = new Map(existingBooks.map((book) => [book.id, book]));
    let added = 0;
    let updatedCount = 0;
    let skipped = 0;

    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      const relativePath =
        getRelativePathForFile(file, effectiveRoot) || normalizeRelativePath(file.name);
      const bookId = makeBookId(source.id, relativePath);
      const existing = existingById.get(bookId) || null;
      const size = Number(file.size) || 0;
      const lastModified = Number(file.lastModified) || 0;
      const stored = await store.getStoredFile(bookId);
      const unchanged =
        existing &&
        stored?.blob &&
        existing.fileSize === size &&
        existing.lastModified === lastModified &&
        existing.inspectedAt != null;

      if (unchanged) {
        skipped += 1;
        onProgress?.({
          phase: "inspect",
          sourceId: source.id,
          sourceName: source.name,
          current: index + 1,
          total: files.length,
          relativePath,
          book: existing,
          added,
          updated: updatedCount,
          skipped,
        });
        continue;
      }

      await store.putStoredFile({
        bookId,
        blob: toStorableBlob(file),
        name: file.name,
        type: file.type || getMimeTypeForFormat(getFormatForFileName(file.name)),
        lastModified: lastModified || now(),
      });
      const inspected = await inspectSafely(file);
      const book = await persistInspectedBook({
        source,
        file,
        relativePath,
        existing,
        inspected,
      });
      existingById.set(bookId, book);
      if (existing) updatedCount += 1;
      else added += 1;
      onProgress?.({
        phase: "inspect",
        sourceId: source.id,
        sourceName: source.name,
        current: index + 1,
        total: files.length,
        relativePath,
        book,
        added,
        updated: updatedCount,
        skipped,
      });
    }

    const updatedSource = { ...source, permission: "granted", lastScanAt: now() };
    await store.putSource(updatedSource);
    return {
      source: updatedSource,
      added,
      updated: updatedCount,
      skipped,
      ignored,
    };
  }

  return {
    scanSource,
    addDirectoryHandle,
    importFiles,
    deleteBookCascade,
  };
}
