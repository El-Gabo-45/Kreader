import { t } from "../i18n/index.js";
const DB_NAME = "kreader-documents";
const DB_VERSION = 1;
const STORE_NAME = "documents";
const LAST_DOCUMENT_KEY = "last-document";
const LAST_VIEW_KEY = "last-view";
const LAST_VIEW_VALUES = new Set(["library", "document"]);

let databasePromise = null;

function hasIndexedDb() {
  return typeof indexedDB !== "undefined";
}

function openDatabase() {
  if (!hasIndexedDb()) {
    return Promise.reject(new Error(t("documents.indexedDbUnavailable")));
  }
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        databasePromise = null;
        reject(request.error || new Error(t("documents.openFailed")));
      };
      request.onblocked = () => {
        databasePromise = null;
        reject(new Error(t("documents.blocked")));
      };
    });
  }
  return databasePromise;
}

async function runRequest(mode, operation) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, mode);
    const store = tx.objectStore(STORE_NAME);
    const request = operation(store);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error(t("documents.indexedDbError")));
    tx.onabort = () => reject(tx.error || new Error(t("documents.transactionAborted")));
  });
}

function toStoredBlob(file) {
  if (typeof Blob !== "undefined" && file instanceof Blob) return file;
  return new Blob([file], { type: file?.type || "" });
}

function toFile(record) {
  const name = record.name || "document";
  const type = record.type || "";
  const lastModified = Number(record.lastModified) || Date.now();
  if (typeof File === "function") {
    return new File([record.blob], name, { type, lastModified });
  }
  return Object.assign(new Blob([record.blob], { type }), {
    name,
    lastModified,
  });
}

export async function saveLastDocument({ file, docType = "pdf" }) {
  if (!file) return false;
  try {
    await runRequest("readwrite", (store) =>
      store.put(
        {
          blob: toStoredBlob(file),
          name: file.name || "document",
          type: file.type || "",
          lastModified: Number(file.lastModified) || Date.now(),
          docType,
          savedAt: Date.now(),
        },
        LAST_DOCUMENT_KEY,
      ),
    );
    return true;
  } catch (error) {
    console.warn(t("documents.saveFailed"), error);
    return false;
  }
}

export async function loadLastDocument() {
  if (!hasIndexedDb()) return null;
  try {
    const record = await runRequest("readonly", (store) => store.get(LAST_DOCUMENT_KEY));
    if (!record?.blob) return null;
    return {
      file: toFile(record),
      docType: record.docType === "epub" ? "epub" : "pdf",
      name: record.name || "document",
    };
  } catch (error) {
    console.warn(t("documents.loadFailed"), error);
    return null;
  }
}

export async function clearLastDocument() {
  if (!hasIndexedDb()) return false;
  try {
    await runRequest("readwrite", (store) => store.delete(LAST_DOCUMENT_KEY));
    return true;
  } catch (error) {
    console.warn(t("documents.clearFailed"), error);
    return false;
  }
}

export async function saveLastView(view) {
  const normalized = String(view || "")
    .trim()
    .toLowerCase();
  if (!LAST_VIEW_VALUES.has(normalized)) return false;
  try {
    await runRequest("readwrite", (store) =>
      store.put(
        {
          view: normalized,
          savedAt: Date.now(),
        },
        LAST_VIEW_KEY,
      ),
    );
    return true;
  } catch (error) {
    console.warn(t("documents.saveFailed"), error);
    return false;
  }
}

export async function loadLastView() {
  if (!hasIndexedDb()) return null;
  try {
    const record = await runRequest("readonly", (store) => store.get(LAST_VIEW_KEY));
    if (!record) return null;
    const value = typeof record === "string" ? record : record.view;
    const normalized = String(value || "")
      .trim()
      .toLowerCase();
    return LAST_VIEW_VALUES.has(normalized) ? normalized : null;
  } catch (error) {
    console.warn(t("documents.loadFailed"), error);
    return null;
  }
}

export async function clearLastView() {
  if (!hasIndexedDb()) return false;
  try {
    await runRequest("readwrite", (store) => store.delete(LAST_VIEW_KEY));
    return true;
  } catch (error) {
    console.warn(t("documents.clearFailed"), error);
    return false;
  }
}
