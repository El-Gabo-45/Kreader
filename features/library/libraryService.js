/**
 * Servicio de biblioteca: orquesta almacén, inspectores y sistema de archivos.
 * Mantiene la lógica de negocio fuera de la interfaz para poder probarla.
 */

import { inspectBookFile } from "./bookInspector.js";
import { LibraryError, defaultCreateId, makeFileFromStored } from "./libraryEntryUtils.js";
import { createLibraryImportOperations } from "./libraryImportOperations.js";

export { LibraryError };
import { getLocale, t } from "../../shared/i18n/index.js";
import { sanitizeCollectionName, isSupportedBookName } from "./libraryModel.js";
import {
  collectDirectoryBookFiles,
  ensureReadPermission,
  getFileListRootName,
  isSameDirectoryHandle,
  queryReadPermission,
  resolveHandlePath,
} from "./librarySources.js";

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

  const importOperations = createLibraryImportOperations({
    store,
    inspectBook,
    getInspectOptions,
    collectDirectoryFiles,
    queryPermission,
    ensurePermission,
    sameDirectory,
    now,
    createId,
  });
  const { scanSource, addDirectoryHandle, importFiles, deleteBookCascade } = importOperations;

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
      if (!file?.name) return null;
      let book = await this.findBookForFile(file);
      if (!book) {
        const canRegister =
          isSupportedBookName(file.name) && (typeof Blob === "undefined" || file instanceof Blob);
        if (!canRegister) return null;
        const rootName = getFileListRootName([file]) || t("library.localFiles");
        await importFiles([file], {
          createSource: true,
          rootName,
          sourceName: rootName,
        });
        book = await this.findBookForFile(file);
        if (!book) return null;
      }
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

    scanSource,
    addDirectoryHandle,
    importFiles,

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
