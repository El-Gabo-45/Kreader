const PROGRESS_KEY_PREFIX = "kreader:progress:";
const LEGACY_PAGE_KEYS = {
  pdf: "pdf_last_page",
  epub: "epub_last_page",
};

let activeDocument = null;

function normalizeDocType(docType, file) {
  if (docType === "epub" || docType === "pdf") return docType;
  if (file?.type === "application/epub+zip") return "epub";
  if (activeDocument?.docType) return activeDocument.docType;
  return "pdf";
}

export function makeDocumentKey(file, docType = "pdf") {
  const name = file?.name || "";
  const size = Number(file?.size) || 0;
  const lastModified = Number(file?.lastModified) || 0;
  return `${normalizeDocType(docType, file)}|${name}|${size}|${lastModified}`;
}

export function setActiveDocument(file, docType) {
  if (!file) {
    activeDocument = null;
    return null;
  }
  const type = normalizeDocType(docType, file);
  activeDocument = {
    file,
    docType: type,
    key: makeDocumentKey(file, type),
  };
  return activeDocument;
}

export function getActiveDocument() {
  return activeDocument;
}

export function clearActiveDocument() {
  activeDocument = null;
}

function getStorage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

function storageKey(key) {
  return `${PROGRESS_KEY_PREFIX}${encodeURIComponent(key)}`;
}

function normalizeProgress(progress) {
  const rawPage = Number(progress?.page);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.round(rawPage) : 1;
  const fraction = Number(progress?.fraction);
  return {
    page,
    cfi: typeof progress?.cfi === "string" && progress.cfi ? progress.cfi : null,
    fraction: Number.isFinite(fraction) ? fraction : null,
  };
}

function readStoredProgress(storage, key) {
  if (!storage || !key) return null;
  try {
    const raw = storage.getItem(storageKey(key));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return normalizeProgress(parsed);
  } catch {
    return null;
  }
}

function readLegacyPage(storage, docType) {
  if (!storage) return null;
  const value = Number(storage.getItem(LEGACY_PAGE_KEYS[docType]));
  if (!Number.isFinite(value) || value < 1) return null;
  return { page: Math.round(value), cfi: null, fraction: null };
}

export function loadReadingProgress(file, docType, options = {}) {
  const type = normalizeDocType(docType, file);
  const storage = getStorage();
  if (!storage) return normalizeProgress({});

  const key =
    file != null
      ? makeDocumentKey(file, type)
      : activeDocument?.docType === type
        ? activeDocument.key
        : null;
  const stored = readStoredProgress(storage, key);
  if (stored) return stored;

  const fallbackToLegacy = options.fallbackToLegacy ?? file == null;
  if (fallbackToLegacy) {
    const legacy = readLegacyPage(storage, type);
    if (legacy) return legacy;
  }
  return normalizeProgress({});
}

export function loadActiveReadingProgress(docType, options = {}) {
  const type = normalizeDocType(docType, activeDocument?.file);
  const fallbackToLegacy = options.fallbackToLegacy ?? !activeDocument;
  return loadReadingProgress(activeDocument?.file ?? null, type, {
    fallbackToLegacy,
  });
}

export function saveReadingProgress(file, docType, progress = {}) {
  const type = normalizeDocType(docType, file);
  const storage = getStorage();
  if (!storage) return normalizeProgress(progress);

  const key =
    file != null
      ? makeDocumentKey(file, type)
      : activeDocument?.docType === type
        ? activeDocument.key
        : null;

  const previous = readStoredProgress(storage, key) ?? {};
  const next = normalizeProgress({
    ...previous,
    ...progress,
    cfi: progress.cfi !== undefined ? progress.cfi : previous.cfi,
    fraction: progress.fraction !== undefined ? progress.fraction : previous.fraction,
  });

  if (key) {
    try {
      storage.setItem(storageKey(key), JSON.stringify(next));
    } catch {
      // localStorage puede estar lleno o deshabilitado; no debe romper la lectura.
    }
  }

  try {
    storage.setItem(LEGACY_PAGE_KEYS[type], String(next.page));
  } catch {
    // ignore
  }
  return next;
}

export function saveActiveReadingProgress(docType, progress = {}) {
  const type = normalizeDocType(docType, activeDocument?.file);
  return saveReadingProgress(activeDocument?.file ?? null, type, progress);
}
