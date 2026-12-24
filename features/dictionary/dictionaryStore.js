/**
 * Almacén persistente de diccionarios en IndexedDB (`kreader-dictionaries`).
 * Guarda metadatos, entradas y kanji por separado. Si IndexedDB no está
 * disponible (modo privado o jsdom) funciona con un almacén en memoria.
 */

import { t } from "../../shared/i18n/index.js";

const DB_VERSION = 1;
const STORE_NAMES = ["dictionaries", "entries", "kanji"];
const KEY_PATHS = {
  dictionaries: "id",
  entries: "id",
  kanji: "id",
};

export const DICTIONARY_DB_NAME = "kreader-dictionaries";

function cloneValue(value) {
  if (Array.isArray(value)) return value.map(cloneValue);
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    const result = {};
    for (const [key, item] of Object.entries(value)) result[key] = cloneValue(item);
    return result;
  }
  return value;
}

function createMemoryMaps() {
  return {
    dictionaries: new Map(),
    entries: new Map(),
    kanji: new Map(),
  };
}

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error(t("dictionary.indexedDbError")));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error || new Error(t("dictionary.indexedDbTransactionError")));
    transaction.onabort = () =>
      reject(transaction.error || new Error(t("dictionary.indexedDbTransactionAborted")));
  });
}

export function createDictionaryStore({
  indexedDB: indexedDb = typeof globalThis !== "undefined" ? globalThis.indexedDB : null,
  databaseName = DICTIONARY_DB_NAME,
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
    console.warn(t("dictionary.indexedDbUnavailable"), error);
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
              const store = db.createObjectStore(storeName, { keyPath: KEY_PATHS[storeName] });
              if (storeName === "entries" || storeName === "kanji") {
                store.createIndex("dictionaryId", "dictionaryId", { unique: false });
              }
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
          fallBackToMemory(new Error(t("dictionary.indexedDbBlocked")));
          resolve(null);
        };
      });
    }
    return databasePromise;
  }

  function dictionaryEntries(dictionaryId) {
    const output = [];
    for (const entry of memory.entries.values()) {
      if (entry.dictionaryId === dictionaryId) output.push(entry);
    }
    return output;
  }

  function dictionaryKanji(dictionaryId) {
    const output = [];
    for (const entry of memory.kanji.values()) {
      if (entry.dictionaryId === dictionaryId) output.push(entry);
    }
    return output;
  }

  function removeByDictionary(storeName, dictionaryId) {
    for (const [key, value] of memory[storeName]) {
      if (value.dictionaryId === dictionaryId) memory[storeName].delete(key);
    }
  }

  return {
    isPersistent: () => mode === "idb",

    async getAllDictionaries() {
      const db = await getDatabase();
      if (!db) return Array.from(memory.dictionaries.values()).map(cloneValue);
      const transaction = db.transaction("dictionaries", "readonly");
      const result = await requestToPromise(transaction.objectStore("dictionaries").getAll());
      return Array.isArray(result) ? result : [];
    },

    async getDictionary(id) {
      const db = await getDatabase();
      if (!db) return cloneValue(memory.dictionaries.get(id) ?? null);
      const transaction = db.transaction("dictionaries", "readonly");
      const result = await requestToPromise(transaction.objectStore("dictionaries").get(id));
      return result ?? null;
    },

    async putDictionary(meta) {
      if (!meta?.id) throw new Error(t("dictionary.idRequired"));
      const db = await getDatabase();
      if (!db) {
        memory.dictionaries.set(meta.id, cloneValue(meta));
        return;
      }
      const transaction = db.transaction("dictionaries", "readwrite");
      transaction.objectStore("dictionaries").put(meta);
      await transactionDone(transaction);
    },

    async putDictionaryData(meta, entries = [], kanji = []) {
      if (!meta?.id) throw new Error(t("dictionary.idRequired"));
      const db = await getDatabase();
      if (!db) {
        memory.dictionaries.set(meta.id, cloneValue(meta));
        for (const entry of entries) memory.entries.set(entry.id, entry);
        for (const item of kanji) memory.kanji.set(item.id, item);
        return;
      }
      const transaction = db.transaction(STORE_NAMES, "readwrite");
      transaction.objectStore("dictionaries").put(meta);
      const entriesStore = transaction.objectStore("entries");
      for (const entry of entries) entriesStore.put(entry);
      const kanjiStore = transaction.objectStore("kanji");
      for (const entry of kanji) kanjiStore.put(entry);
      await transactionDone(transaction);
    },

    async getEntries(dictionaryId) {
      const db = await getDatabase();
      if (!db) return dictionaryEntries(dictionaryId);
      const transaction = db.transaction("entries", "readonly");
      const index = transaction.objectStore("entries").index("dictionaryId");
      const result = await requestToPromise(index.getAll(dictionaryId));
      return Array.isArray(result) ? result : [];
    },

    async getKanji(dictionaryId) {
      const db = await getDatabase();
      if (!db) return dictionaryKanji(dictionaryId);
      const transaction = db.transaction("kanji", "readonly");
      const index = transaction.objectStore("kanji").index("dictionaryId");
      const result = await requestToPromise(index.getAll(dictionaryId));
      return Array.isArray(result) ? result : [];
    },

    async deleteDictionary(id) {
      const db = await getDatabase();
      if (!db) {
        memory.dictionaries.delete(id);
        removeByDictionary("entries", id);
        removeByDictionary("kanji", id);
        return;
      }
      const transaction = db.transaction(STORE_NAMES, "readwrite");
      transaction.objectStore("dictionaries").delete(id);
      const KeyRange = typeof globalThis !== "undefined" ? globalThis.IDBKeyRange : null;
      for (const storeName of ["entries", "kanji"]) {
        const store = transaction.objectStore(storeName);
        if (KeyRange) {
          store.delete(KeyRange.bound(`${id}:`, `${id}:\uffff`));
        } else {
          const keysRequest = store.getAllKeys();
          keysRequest.onsuccess = () => {
            for (const key of keysRequest.result || []) {
              if (String(key).startsWith(`${id}:`)) store.delete(key);
            }
          };
        }
      }
      await transactionDone(transaction);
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
