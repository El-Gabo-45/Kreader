/**
 * Entidades y conversiones básicas compartidas por los servicios de biblioteca.
 */

import { getMimeTypeForFormat } from "./libraryModel.js";

export class LibraryError extends Error {
  constructor(code, message, options) {
    super(message, options);
    this.name = "LibraryError";
    this.code = code;
  }
}

let fallbackIdCounter = 0;

export function defaultCreateId(prefix) {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return `${prefix}_${uuid.slice(0, 8)}`;
  fallbackIdCounter += 1;
  return `${prefix}_${Date.now().toString(36)}${fallbackIdCounter.toString(36)}`;
}

export function toStorableBlob(file) {
  if (typeof Blob !== "undefined" && file instanceof Blob) return file;
  return new Blob([file], { type: file?.type || "" });
}

export function makeFileFromStored(stored, book) {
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

