const DB_NAME = "kreader-user-fonts";
const DB_VERSION = 1;
const STORE_NAME = "fonts";
export const USER_FONT_MAX_BYTES = 10 * 1024 * 1024;

const registry = new Map();
const USER_FONT_STYLE_RE = /^user:([a-z0-9-]{1,80})$/i;
const FONT_FORMATS = new Map([
  [".woff", { mime: "font/woff", cssFormat: "woff", signature: "wOFF" }],
  [".woff2", { mime: "font/woff2", cssFormat: "woff2", signature: "wOF2" }],
  [".ttf", { mime: "font/ttf", cssFormat: "truetype", signature: "\u0000\u0001\u0000\u0000" }],
  [".otf", { mime: "font/otf", cssFormat: "opentype", signature: "OTTO" }],
]);

let databasePromise = null;

export function getUserFontId(fontStyle) {
  return USER_FONT_STYLE_RE.exec(String(fontStyle ?? ""))?.[1] || null;
}

export function getUserFontStyle(id) {
  const normalized = String(id ?? "");
  return /^[a-z0-9-]{1,80}$/i.test(normalized) ? `user:${normalized}` : "";
}

export function getUserFontFormat(fileName) {
  const extension = String(fileName ?? "")
    .toLowerCase()
    .match(/\.[^.]+$/)?.[0];
  return FONT_FORMATS.get(extension) || null;
}

export function hasUserFontSignature(buffer, format) {
  const expected = format?.signature;
  if (!expected || !(buffer instanceof ArrayBuffer) || buffer.byteLength < expected.length) {
    return false;
  }
  const bytes = new Uint8Array(buffer, 0, expected.length);
  return [...bytes].every((byte, index) => byte === expected.charCodeAt(index));
}

export async function validateUserFontFile(file) {
  const format = getUserFontFormat(file?.name);
  if (!format) throw new Error("unsupported-format");
  if (!Number.isFinite(file?.size) || file.size <= 0 || file.size > USER_FONT_MAX_BYTES) {
    throw new Error("invalid-size");
  }

  const buffer = await file.arrayBuffer();
  if (!hasUserFontSignature(buffer, format)) throw new Error("invalid-font");

  const face = new FontFace("KreaderFontValidation", buffer);
  await face.load();
  return { buffer, format };
}

function openDatabase() {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("indexeddb-unavailable"));
  }
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE_NAME)) {
          request.result.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        databasePromise = null;
        reject(request.error || new Error("indexeddb-open-failed"));
      };
      request.onblocked = () => {
        databasePromise = null;
        reject(new Error("indexeddb-blocked"));
      };
    });
  }
  return databasePromise;
}

async function runRequest(mode, operation) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, mode);
    const request = operation(transaction.objectStore(STORE_NAME));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("indexeddb-request-failed"));
    transaction.onabort = () =>
      reject(transaction.error || new Error("indexeddb-transaction-aborted"));
  });
}

export function loadUserFonts() {
  return runRequest("readonly", (store) => store.getAll());
}

export function saveUserFont(record) {
  return runRequest("readwrite", (store) => store.put(record));
}

export function deleteUserFont(id) {
  return runRequest("readwrite", (store) => store.delete(id));
}

export async function registerUserFont(record) {
  const id = String(record?.id ?? "");
  const buffer = await record?.blob?.arrayBuffer?.();
  if (!getUserFontStyle(id) || !(buffer instanceof ArrayBuffer)) {
    throw new Error("invalid-font-record");
  }
  const family = `KreaderUserFont_${id.replaceAll("-", "_")}`;
  const face = new FontFace(family, buffer);
  await face.load();
  document.fonts.add(face);
  const previous = registry.get(id);
  if (previous) unregisterUserFont(id);
  const url = URL.createObjectURL(record.blob);
  const registered = { id, name: record.name, family, url, format: record.format, face };
  registry.set(id, registered);
  return registered;
}

export function unregisterUserFont(id) {
  const previous = registry.get(String(id));
  if (!previous) return false;
  document.fonts.delete(previous.face);
  URL.revokeObjectURL(previous.url);
  registry.delete(String(id));
  return true;
}

export function getRegisteredUserFont(id) {
  return registry.get(String(id)) || null;
}
