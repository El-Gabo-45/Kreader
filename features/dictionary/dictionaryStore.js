/**
 * Almacén persistente de diccionarios en IndexedDB (`kreader-dictionaries`).
 * Guarda metadatos, entradas y kanji por separado. Si IndexedDB no está
 * disponible (modo privado o jsdom) funciona con un almacén en memoria.
 */

import { t } from "../../shared/i18n/index.js";
import { buildEntrySearchKeys, rankEntryKeys } from "./dictionaryModel.js";

const DB_VERSION = 3;
const STORE_NAMES = ["dictionaries", "entries", "kanji", "searchIndex"];
const KEY_PATHS = {
  dictionaries: "id",
  entries: "id",
  kanji: "id",
  searchIndex: "id",
};

export const DICTIONARY_DB_NAME = "kreader-dictionaries";

function cloneValue(value) {
  if (ArrayBuffer.isView(value)) return value.slice ? value.slice() : value;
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
    searchIndex: new Map(),
  };
}

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error(t("dictionary.indexedDbError")));
  });
}

function entryFoldKeys(entry) {
  if (typeof entry?.foldTerm === "string" && entry.foldTerm) {
    return {
      term: entry.foldTerm,
      reading:
        typeof entry.foldReading === "string" && entry.foldReading
          ? entry.foldReading
          : entry.foldTerm,
    };
  }
  const keys = buildEntrySearchKeys(entry);
  return {
    term: keys.foldTerm || "",
    reading: keys.foldReading || keys.foldTerm || "",
  };
}

function dedupeEntries(lists) {
  const unique = new Map();
  for (const list of lists) {
    for (const entry of Array.isArray(list) ? list : []) {
      if (entry?.id !== undefined && !unique.has(entry.id)) unique.set(entry.id, entry);
    }
  }
  return Array.from(unique.values());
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
          const transaction = request.transaction;
          if (transaction) {
            const entries = transaction.objectStore("entries");
            const entryIndexes = [
              ["dictionaryTerm", ["dictionaryId", "term"]],
              ["dictionaryReading", ["dictionaryId", "reading"]],
              ["dictionaryFoldTerm", ["dictionaryId", "foldTerm"]],
              ["dictionaryFoldReading", ["dictionaryId", "foldReading"]],
            ];
            for (const [name, keyPath] of entryIndexes) {
              if (!entries.indexNames.contains(name)) {
                entries.createIndex(name, keyPath, { unique: false });
              }
            }
            const kanji = transaction.objectStore("kanji");
            if (!kanji.indexNames.contains("dictionaryCharacter")) {
              kanji.createIndex("dictionaryCharacter", ["dictionaryId", "character"], {
                unique: false,
              });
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

  function memoryEntriesFor(dictionaryId) {
    return dictionaryEntries(dictionaryId);
  }

  function memoryEntriesByExactTerms(dictionaryId, terms) {
    const wanted = new Set(
      Array.from(terms || [])
        .map((term) => String(term))
        .filter(Boolean),
    );
    if (wanted.size === 0) return [];
    const output = [];
    for (const entry of memoryEntriesFor(dictionaryId)) {
      if (
        wanted.has(String(entry.term || "")) ||
        (entry.reading && wanted.has(String(entry.reading)))
      ) {
        output.push(entry);
      }
    }
    return output;
  }

  function memoryEntriesByFolded(dictionaryId, predicate) {
    const output = [];
    for (const entry of memoryEntriesFor(dictionaryId)) {
      const folded = entryFoldKeys(entry);
      if (predicate(folded)) output.push(entry);
    }
    return output;
  }

  function entryWithSearchKeys(entry) {
    const searchKeys = buildEntrySearchKeys(entry);
    const updated = { ...entry, foldTerm: searchKeys.foldTerm };
    if (searchKeys.foldReading && searchKeys.foldReading !== searchKeys.foldTerm) {
      updated.foldReading = searchKeys.foldReading;
    } else {
      delete updated.foldReading;
    }
    return updated;
  }

  function needsSearchKeys(entry) {
    if (!entry || typeof entry.foldTerm !== "string" || !entry.foldTerm) return true;
    const keys = buildEntrySearchKeys(entry);
    return (
      keys.foldTerm !== entry.foldTerm ||
      (Boolean(keys.foldReading) &&
        keys.foldReading !== keys.foldTerm &&
        keys.foldReading !== entry.foldReading)
    );
  }

  async function yieldToStoreTurn() {
    if (typeof globalThis.scheduler?.yield === "function") return globalThis.scheduler.yield();
    return new Promise((resolve) => setTimeout(resolve, 0));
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

    async putDictionaryData(meta, entries = [], kanji = [], searchIndex = null) {
      if (!meta?.id) throw new Error(t("dictionary.idRequired"));
      const db = await getDatabase();
      if (!db) {
        memory.dictionaries.set(meta.id, cloneValue(meta));
        for (const entry of entries) memory.entries.set(entry.id, entry);
        for (const item of kanji) memory.kanji.set(item.id, item);
        if (searchIndex) memory.searchIndex.set(meta.id, cloneValue(searchIndex));
        return;
      }
      const transaction = db.transaction(STORE_NAMES, "readwrite");
      transaction.objectStore("dictionaries").put(meta);
      const entriesStore = transaction.objectStore("entries");
      for (const entry of entries) entriesStore.put(entry);
      const kanjiStore = transaction.objectStore("kanji");
      for (const entry of kanji) kanjiStore.put(entry);
      if (searchIndex) {
        transaction.objectStore("searchIndex").put({ ...searchIndex, id: meta.id });
      }
      await transactionDone(transaction);
    },

    async getSearchIndex(dictionaryId) {
      if (!dictionaryId) return null;
      const db = await getDatabase();
      if (!db) return cloneValue(memory.searchIndex.get(dictionaryId) ?? null);
      const transaction = db.transaction("searchIndex", "readonly");
      const result = await requestToPromise(transaction.objectStore("searchIndex").get(dictionaryId));
      return result ?? null;
    },

    async putSearchIndex(dictionaryId, searchIndex) {
      if (!dictionaryId || !searchIndex) return false;
      const db = await getDatabase();
      if (!db) {
        memory.searchIndex.set(dictionaryId, cloneValue(searchIndex));
        return true;
      }
      const transaction = db.transaction("searchIndex", "readwrite");
      transaction.objectStore("searchIndex").put({ ...searchIndex, id: dictionaryId });
      await transactionDone(transaction);
      return true;
    },

    async getEntriesByIds(entryIds = []) {
      const ids = Array.from(
        new Set(
          Array.from(entryIds || [])
            .map((id) => String(id || ""))
            .filter(Boolean),
        ),
      );
      if (ids.length === 0) return [];
      const db = await getDatabase();
      if (!db) {
        const output = [];
        for (const id of ids) {
          const entry = memory.entries.get(id);
          if (entry) output.push(entry);
        }
        return output;
      }
      const transaction = db.transaction("entries", "readonly");
      const store = transaction.objectStore("entries");
      const entries = await Promise.all(
        ids.map((id) => requestToPromise(store.get(id))),
      );
      return entries.filter(Boolean);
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

    async getEntriesByExactTerms(dictionaryId, terms = []) {
      const db = await getDatabase();
      if (!db) return memoryEntriesByExactTerms(dictionaryId, terms);
      const uniqueTerms = Array.from(
        new Set(
          Array.from(terms || [])
            .map((term) => String(term))
            .filter(Boolean),
        ),
      );
      if (uniqueTerms.length === 0) return [];
      const transaction = db.transaction("entries", "readonly");
      const store = transaction.objectStore("entries");
      const termIndex = store.index("dictionaryTerm");
      const readingIndex = store.index("dictionaryReading");
      const requests = [];
      for (const term of uniqueTerms) {
        const key = [dictionaryId, term];
        requests.push(requestToPromise(termIndex.getAll(key)));
        requests.push(requestToPromise(readingIndex.getAll(key)));
      }
      return dedupeEntries(await Promise.all(requests));
    },

    async getEntriesByFoldedPrefix(dictionaryId, prefix = "") {
      const normalized = String(prefix || "");
      if (!normalized) return [];
      const db = await getDatabase();
      if (!db) {
        return memoryEntriesByFolded(dictionaryId, (folded) =>
          folded.term.startsWith(normalized) || folded.reading.startsWith(normalized),
        );
      }
      const Range = globalThis.IDBKeyRange;
      if (!Range) return [];
      const range = Range.bound(
        [dictionaryId, normalized],
        [dictionaryId, `${normalized}\uffff`],
      );
      const transaction = db.transaction("entries", "readonly");
      const store = transaction.objectStore("entries");
      const results = await Promise.all([
        requestToPromise(store.index("dictionaryFoldTerm").getAll(range)),
        requestToPromise(store.index("dictionaryFoldReading").getAll(range)),
      ]);
      return dedupeEntries(results);
    },

    async getEntriesByFoldedContains(dictionaryId, substring = "") {
      const needle = String(substring || "");
      if (!needle) return [];
      const db = await getDatabase();
      if (!db) {
        return memoryEntriesByFolded(
          dictionaryId,
          (folded) => folded.term.includes(needle) || folded.reading.includes(needle),
        );
      }
      const Range = globalThis.IDBKeyRange;
      if (!Range) return [];
      const range = Range.bound([dictionaryId], [dictionaryId, []], false, true);
      const transaction = db.transaction("entries", "readonly");
      const store = transaction.objectStore("entries");
      const primaryKeys = new Set();
      const scan = (indexName) =>
        new Promise((resolve, reject) => {
          const request = store.index(indexName).openKeyCursor(range);
          request.onerror = () =>
            reject(request.error || new Error(t("dictionary.indexedDbError")));
          request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) {
              resolve();
              return;
            }
            const key = Array.isArray(cursor.key) ? cursor.key[1] : cursor.key;
            if (typeof key === "string" && key.includes(needle)) {
              primaryKeys.add(cursor.primaryKey);
            }
            cursor.continue();
          };
        });
      await Promise.all([scan("dictionaryFoldTerm"), scan("dictionaryFoldReading")]);
      if (primaryKeys.size === 0) return [];
      const readTransaction = db.transaction("entries", "readonly");
      const readStore = readTransaction.objectStore("entries");
      const entries = await Promise.all(
        Array.from(primaryKeys).map((key) => requestToPromise(readStore.get(key))),
      );
      return entries.filter(Boolean);
    },

    async getKanjiByCharacters(dictionaryId, characters = []) {
      const wanted = new Set(
        Array.from(characters || [])
          .map((character) => String(character))
          .filter(Boolean),
      );
      if (wanted.size === 0) return [];
      const db = await getDatabase();
      if (!db) {
        return dictionaryKanji(dictionaryId).filter((entry) =>
          wanted.has(String(entry.character || "")),
        );
      }
      const transaction = db.transaction("kanji", "readonly");
      const index = transaction.objectStore("kanji").index("dictionaryCharacter");
      const requests = Array.from(wanted).map((character) =>
        requestToPromise(index.getAll([dictionaryId, character])),
      );
      return dedupeEntries(await Promise.all(requests));
    },

    async getEntriesByLegacyQuery(dictionaryId, queryObj) {
      if (!queryObj?.folded) return [];
      const db = await getDatabase();
      if (!db) {
        const output = [];
        for (const entry of memoryEntriesFor(dictionaryId)) {
          const rank = rankEntryKeys(buildEntrySearchKeys(entry), queryObj);
          if (rank !== null) output.push({ entry, rank });
        }
        return output;
      }
      const Range = globalThis.IDBKeyRange;
      if (!Range) return [];
      const transaction = db.transaction("entries", "readonly");
      const store = transaction.objectStore("entries");
      const range = Range.bound(`${dictionaryId}:`, `${dictionaryId}:\uffff`);
      return new Promise((resolve, reject) => {
        const output = [];
        const request = store.openCursor(range);
        request.onerror = () =>
          reject(request.error || new Error(t("dictionary.indexedDbError")));
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) {
            resolve(output);
            return;
          }
          const entry = cursor.value;
          const rank = rankEntryKeys(buildEntrySearchKeys(entry), queryObj);
          if (rank !== null) output.push({ entry, rank });
          cursor.continue();
        };
      });
    },

    async rebuildSearchIndex(dictionaryId, { chunkSize = 1000 } = {}) {
      if (!dictionaryId) return 0;
      const db = await getDatabase();
      if (!db) {
        let updated = 0;
        for (const [key, entry] of memory.entries) {
          if (entry.dictionaryId !== dictionaryId) continue;
          if (!needsSearchKeys(entry)) continue;
          memory.entries.set(key, entryWithSearchKeys(entry));
          updated += 1;
        }
        return updated;
      }
      const Range = globalThis.IDBKeyRange;
      if (!Range) return 0;
      const safeChunk = Math.max(100, Math.min(5000, Number(chunkSize) || 1000));
      const lowerKey = `${dictionaryId}:`;
      const upperKey = `${dictionaryId}:\uffff`;
      let lastKey = null;
      let updated = 0;
      for (;;) {
        const transaction = db.transaction("entries", "readwrite");
        const store = transaction.objectStore("entries");
        const range = lastKey
          ? Range.bound(lastKey, upperKey, true, false)
          : Range.bound(lowerKey, upperKey);
        let processed = 0;
        let nextKey = null;
        let changedInChunk = 0;
        await new Promise((resolve, reject) => {
          const request = store.openCursor(range);
          request.onerror = () =>
            reject(request.error || new Error(t("dictionary.indexedDbError")));
          request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor || processed >= safeChunk) {
              resolve();
              return;
            }
            const entry = cursor.value;
            if (needsSearchKeys(entry)) {
              cursor.update(entryWithSearchKeys(entry));
              changedInChunk += 1;
            }
            nextKey = cursor.primaryKey;
            processed += 1;
            cursor.continue();
          };
        });
        await transactionDone(transaction);
        updated += changedInChunk;
        lastKey = nextKey;
        if (processed < safeChunk || !lastKey) break;
        await yieldToStoreTurn();
      }
      return updated;
    },

    async deleteDictionary(id) {
      const db = await getDatabase();
      if (!db) {
        memory.dictionaries.delete(id);
        removeByDictionary("entries", id);
        removeByDictionary("kanji", id);
        memory.searchIndex.delete(id);
        return;
      }
      const transaction = db.transaction(STORE_NAMES, "readwrite");
      transaction.objectStore("dictionaries").delete(id);
      transaction.objectStore("searchIndex").delete(id);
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
