/**
 * Servicio de biblioteca: orquesta almacén, inspectores y sistema de archivos.
 * Mantiene la lógica de negocio fuera de la interfaz para poder probarla.
 */

import { inspectBookFile } from "./bookInspector.js";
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
  sanitizeCollectionName,
} from "./libraryModel.js";
import {
  collectDirectoryBookFiles,
  ensureReadPermission,
  getFileListRootName,
  getRelativePathForFile,
  isSameDirectoryHandle,
  queryReadPermission,
  resolveHandlePath,
} from "./librarySources.js";

export class LibraryError extends Error {
  constructor(code, message, options) {
    super(message, options);
    this.name = "LibraryError";
    this.code = code;
  }
}

let fallbackIdCounter = 0;

function defaultCreateId(prefix) {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return `${prefix}_${uuid.slice(0, 8)}`;
  fallbackIdCounter += 1;
  return `${prefix}_${Date.now().toString(36)}${fallbackIdCounter.toString(36)}`;
}

function toStorableBlob(file) {
  if (typeof Blob !== "undefined" && file instanceof Blob) return file;
  return new Blob([file], { type: file?.type || "" });
}

function makeFileFromStored(stored, book) {
  const fileName = book?.fileName || stored?.name || "document";
  const type = stored?.type || getMimeTypeForFormat(book?.format) || "";
  const bookModified = Number(book?.lastModified);
  const storedModified = Number(stored?.lastModified);
  const lastModified =
    Number.isFinite(bookModified) && bookModified > 0
      ? bookModified
      : Number.isFinite(storedModified) && storedModified > 0
        ? storedModified
        : 0;
  if (typeof File === "function") {
    return new File([stored.blob], fileName, { type, lastModified });
  }
  return Object.assign(new Blob([stored.blob], { type }), {
    name: fileName,
    lastModified,
  });
}

export function createLibraryService({
  store,
  inspectBook = inspectBookFile,
  getInspectOptions = null,
  collectDirectoryFiles = collectDirectoryBookFiles,
  queryPermission = queryReadPermission,
  ensurePermission = ensureReadPermission,
  resolveFile = resolveHandlePath,
  sameDirectory = isSameDirectoryHandle,
  now = () => Date.now(),
  createId = defaultCreateId,
} = {}) {
  if (!store) throw new Error(t("library.needService"));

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

  return {
    async loadState() {
      const [books, collections, sources] = await Promise.all([
        store.getAllBooks(),
        store.getAllCollections(),
        store.getAllSources(),
      ]);
      collections.sort(
        (a, b) =>
          (a.createdAt || 0) - (b.createdAt || 0) ||
          String(a.name || "").localeCompare(String(b.name || ""), getLocale()),
      );
      sources.sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));
      return { books, collections, sources };
    },

    getBook: (bookId) => store.getBook(bookId),
    getSource: (sourceId) => store.getSource(sourceId),
    getCover: (bookId) => store.getCover(bookId),
    getStoredFile: (bookId) => store.getStoredFile(bookId),

    async createCollection(name) {
      const cleanName = sanitizeCollectionName(name);
      if (!cleanName) {
        throw new LibraryError("invalid", t("library.collectionNameRequired"));
      }
      const existing = await store.getAllCollections();
      const duplicate = existing.some(
        (collection) =>
          String(collection.name || "").toLocaleLowerCase(getLocale()) ===
          cleanName.toLocaleLowerCase(getLocale()),
      );
      if (duplicate) {
        throw new LibraryError("duplicate", t("library.collectionNameExists"));
      }
      const collection = { id: await createId("col"), name: cleanName, createdAt: now() };
      await store.putCollection(collection);
      return collection;
    },

    async deleteCollection(collectionId) {
      await store.deleteCollection(collectionId);
      const books = await store.getAllBooks();
      let updatedBooks = 0;
      for (const book of books) {
        if (!Array.isArray(book.collectionIds) || !book.collectionIds.includes(collectionId)) {
          continue;
        }
        const next = {
          ...book,
          collectionIds: book.collectionIds.filter((id) => id !== collectionId),
          updatedAt: now(),
        };
        await store.putBook(next);
        updatedBooks += 1;
      }
      return { updatedBooks };
    },

    async toggleFavorite(bookId, forceValue) {
      const book = await store.getBook(bookId);
      if (!book) throw new LibraryError("missing", t("library.bookNotInLibraryShort"));
      const next = {
        ...book,
        favorite: typeof forceValue === "boolean" ? forceValue : !book.favorite,
        updatedAt: now(),
      };
      await store.putBook(next);
      return next;
    },

    async setBookCollections(bookId, collectionIds) {
      const book = await store.getBook(bookId);
      if (!book) throw new LibraryError("missing", t("library.bookNotInLibraryShort"));
      const collections = await store.getAllCollections();
      const validIds = new Set(collections.map((collection) => collection.id));
      const nextIds = Array.from(new Set(Array.isArray(collectionIds) ? collectionIds : [])).filter(
        (id) => validIds.has(id),
      );
      const next = { ...book, collectionIds: nextIds, updatedAt: now() };
      await store.putBook(next);
      return next;
    },

    async markBookOpened(bookId) {
      const book = await store.getBook(bookId);
      if (!book) return null;
      const next = { ...book, lastOpenedAt: now() };
      await store.putBook(next);
      return next;
    },

    async findBookForFile(file) {
      if (!file?.name) return null;
      const books = await store.getAllBooks();
      const size = Number(file.size) || 0;
      const lastModified = Number(file.lastModified) || 0;
      const exact = books.find(
        (book) =>
          book.fileName === file.name &&
          book.fileSize === size &&
          book.lastModified === lastModified,
      );
      if (exact) return exact;
      return books.find((book) => book.fileName === file.name && book.fileSize === size) || null;
    },

    async notifyFileOpened(file) {
      const book = await this.findBookForFile(file);
      if (!book) return null;
      return this.markBookOpened(book.id);
    },

    async updateBookTotalPages(file, totalPages) {
      const total = Math.round(Number(totalPages));
      if (!Number.isFinite(total) || total <= 0) return null;
      const book = await this.findBookForFile(file);
      if (!book) return null;
      if (Number(book.totalPages) === total) return book;
      const next = { ...book, totalPages: total, updatedAt: now() };
      await store.putBook(next);
      return next;
    },

    async getBookFile(bookId, { interactivePermission = true } = {}) {
      const book = await store.getBook(bookId);
      if (!book) {
        throw new LibraryError("missing", t("library.bookNotInLibraryShort"));
      }
      const source = await store.getSource(book.sourceId);
      if (!source) {
        throw new LibraryError("source-missing", t("library.sourceUnavailable"));
      }

      if (source.kind === "directory") {
        const permitted = await ensurePermission(source.handle, {
          interactive: interactivePermission,
        });
        if (!permitted) {
          throw new LibraryError(
            "permission",
            t("library.sourcePermission", { name: source.name }),
          );
        }
        try {
          return await resolveFile(source.handle, book.relativePath);
        } catch (error) {
          throw new LibraryError(
            "missing",
            t("library.sourceFileMissing", { file: book.fileName, name: source.name }),
            { cause: error },
          );
        }
      }

      if (source.kind === "files") {
        const stored = await store.getStoredFile(bookId);
        if (!stored?.blob) {
          throw new LibraryError(
            "missing",
            t("library.sourceCopyMissing", { file: book.fileName }),
          );
        }
        return makeFileFromStored(stored, book);
      }

      throw new LibraryError("source-missing", t("library.sourceUnsupported"));
    },

    async addDirectoryHandle(handle, { interactivePermission = true, onProgress } = {}) {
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
    },

    async importFiles(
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
    },

    scanSource,

    async removeBook(bookId) {
      await deleteBookCascade(bookId);
      return true;
    },

    async removeSource(sourceId) {
      const books = (await store.getAllBooks()).filter((book) => book.sourceId === sourceId);
      for (const book of books) {
        await deleteBookCascade(book.id);
      }
      await store.deleteSource(sourceId);
      return { removedBooks: books.length };
    },
  };
}
