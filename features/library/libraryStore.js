/**
 * Almacén persistente de la biblioteca en IndexedDB (`kreader-library`).
 * Guarda libros, portadas, fuentes (incluidos handles de carpetas), colecciones
 * y copias de archivos para navegadores sin File System Access API.
 *
 * Si IndexedDB no está disponible (por ejemplo en modo privado o en jsdom),
 * funciona con un almacén en memoria para no interrumpir la lectura.
 */

import { t } from "../../shared/i18n/index.js";

const DB_VERSION = 1;
const STORE_NAMES = ["books", "covers", "sources", "collections", "files"];
const KEY_PATHS = {
  books: "id",
  covers: "bookId",
  sources: "id",
  collections: "id",
  files: "bookId",
};

export const LIBRARY_DB_NAME = "kreader-library";

function cloneValue(value) {
  if (Array.isArray(value)) return value.map(cloneValue);
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    const result = {};
    for (const [key, item] of Object.entries(value)) {
      result[key] = cloneValue(item);
    }
    return result;
  }
  return value;
}

function createMemoryMaps() {
  return {
    books: new Map(),
    covers: new Map(),
    sources: new Map(),
    collections: new Map(),
    files: new Map(),
  };
}

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error(t("library.indexedDbError")));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error || new Error(t("library.indexedDbTransactionError")));
    transaction.onabort = () =>
      reject(transaction.error || new Error(t("library.indexedDbTransactionAborted")));
  });
}

export function createLibraryStore({
  indexedDB: indexedDb = typeof globalThis !== "undefined" ? globalThis.indexedDB : null,
  databaseName = LIBRARY_DB_NAME,
} = {}) {
  const memory = createMemoryMaps();
  let mode = indexedDb ? "idb" : "memory";
  let database = null;
  let databasePromise = null;

  function fallBackToMemory(error) {
    if (mode !== "idb") return;
    mode = "memory";
    database = null;
    databasePromise = null;
    console.warn(t("library.indexedDbUnavailable"), error);
  }

  async function getDatabase() {
    if (mode === "memory" || !indexedDb) return null;
    if (database) return database;
    if (!databasePromise) {
      databasePromise = new Promise((resolve) => {
        let request;
        try {
          request = indexedDb.open(databaseName, DB_VERSION);
        } catch (error) {
          fallBackToMemory(error);
          resolve(null);
          return;
        }
        request.onupgradeneeded = () => {
          const db = request.result;
          for (const storeName of STORE_NAMES) {
            if (!db.objectStoreNames.contains(storeName)) {
              db.createObjectStore(storeName, { keyPath: KEY_PATHS[storeName] });
            }
          }
        };
        request.onsuccess = () => {
          database = request.result;
          resolve(database);
        };
        request.onerror = () => {
          fallBackToMemory(request.error);
          resolve(null);
        };
        request.onblocked = () => {
          fallBackToMemory(new Error(t("library.indexedDbBlocked")));
          resolve(null);
        };
      });
    }
    return databasePromise;
  }

  async function readAll(storeName) {
    const db = await getDatabase();
    if (!db) return Array.from(memory[storeName].values()).map(cloneValue);
    const transaction = db.transaction(storeName, "readonly");
    const result = await requestToPromise(transaction.objectStore(storeName).getAll());
    return Array.isArray(result) ? result : [];
  }

  async function readOne(storeName, key) {
    const db = await getDatabase();
    if (!db) return cloneValue(memory[storeName].get(key) ?? null);
    const transaction = db.transaction(storeName, "readonly");
    const result = await requestToPromise(transaction.objectStore(storeName).get(key));
    return result ?? null;
  }

  async function writeOne(storeName, record) {
    const db = await getDatabase();
    if (!db) {
      memory[storeName].set(record[KEY_PATHS[storeName]], cloneValue(record));
      return;
    }
    const transaction = db.transaction(storeName, "readwrite");
    transaction.objectStore(storeName).put(record);
    await transactionDone(transaction);
  }

  async function removeOne(storeName, key) {
    const db = await getDatabase();
    if (!db) {
      memory[storeName].delete(key);
      return;
    }
    const transaction = db.transaction(storeName, "readwrite");
    transaction.objectStore(storeName).delete(key);
    await transactionDone(transaction);
  }

  return {
    isPersistent: () => mode === "idb",

    async getAllBooks() {
      return readAll("books");
    },
    async getBook(id) {
      return readOne("books", id);
    },
    async putBook(book) {
      if (!book?.id) throw new Error(t("library.bookIdRequired"));
      await writeOne("books", book);
    },
    async deleteBook(id) {
      await removeOne("books", id);
    },

    async getCover(bookId) {
      const record = await readOne("covers", bookId);
      return record?.blob || null;
    },
    async putCover(bookId, blob) {
      if (!bookId || !blob) return;
      await writeOne("covers", { bookId, blob });
    },
    async deleteCover(bookId) {
      await removeOne("covers", bookId);
    },

    async getAllSources() {
      return readAll("sources");
    },
    async getSource(id) {
      return readOne("sources", id);
    },
    async putSource(source) {
      if (!source?.id) throw new Error(t("library.sourceIdRequired"));
      await writeOne("sources", source);
    },
    async deleteSource(id) {
      await removeOne("sources", id);
    },

    async getAllCollections() {
      return readAll("collections");
    },
    async getCollection(id) {
      return readOne("collections", id);
    },
    async putCollection(collection) {
      if (!collection?.id) throw new Error(t("library.collectionIdRequired"));
      await writeOne("collections", collection);
    },
    async deleteCollection(id) {
      await removeOne("collections", id);
    },

    async getStoredFile(bookId) {
      return readOne("files", bookId);
    },
    async putStoredFile(record) {
      if (!record?.bookId) throw new Error(t("library.fileBookIdRequired"));
      await writeOne("files", record);
    },
    async deleteStoredFile(bookId) {
      await removeOne("files", bookId);
    },

    async clear() {
      for (const storeName of STORE_NAMES) memory[storeName].clear();
      const db = await getDatabase();
      if (!db) return;
      const transaction = db.transaction(STORE_NAMES, "readwrite");
      for (const storeName of STORE_NAMES) transaction.objectStore(storeName).clear();
      await transactionDone(transaction);
    },

    close() {
      if (database) {
        try {
          database.close();
        } catch {
          // ignorar
        }
      }
      database = null;
      databasePromise = null;
    },
  };
}
