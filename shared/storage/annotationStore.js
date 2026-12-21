import { getActiveDocument, makeDocumentKey } from "./readingProgress.js";
import {
  ANNOTATION_TOOLS,
  HIGHLIGHT_DEFAULT_THICKNESS,
  UNDERLINE_DEFAULT_THICKNESS,
  createAnnotationId,
} from "../annotations/geometry.js";

const ANNOTATIONS_KEY_PREFIX = "kreader:annotations:";
const MAX_EXCERPT_LENGTH = 500;

function getStorage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

function storageKey(key) {
  return `${ANNOTATIONS_KEY_PREFIX}${encodeURIComponent(key)}`;
}

function normalizeColor(value, tool) {
  if (typeof value === "string" && value.trim()) return value.trim();
  return tool === "highlight" ? "#ffff00" : "#000000";
}

function normalizeThickness(value, tool) {
  const number = Number(value);
  if (Number.isFinite(number) && number > 0) return number;
  return tool === "highlight" ? HIGHLIGHT_DEFAULT_THICKNESS : UNDERLINE_DEFAULT_THICKNESS;
}

function normalizeExcerpt(value) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, MAX_EXCERPT_LENGTH);
}

function normalizeTimestamp(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function normalizePdfAnnotation(raw, base) {
  const page = Number(raw.page);
  const spanIndex = Number(raw.spanIndex);
  const startOffset = Number(raw.startOffset);
  const endOffset = Number(raw.endOffset);
  if (
    !Number.isFinite(page) ||
    page < 1 ||
    !Number.isFinite(spanIndex) ||
    spanIndex < 0 ||
    !Number.isFinite(startOffset) ||
    startOffset < 0 ||
    !Number.isFinite(endOffset) ||
    endOffset <= startOffset
  ) {
    return null;
  }

  const rotation = Number(raw.rotation);
  const annotation = {
    ...base,
    source: typeof raw.source === "string" && raw.source ? raw.source : "selection",
    page: Math.max(1, Math.round(page)),
    rotation: Number.isFinite(rotation) ? rotation : 0,
    spanIndex: Math.max(0, Math.round(spanIndex)),
    startOffset: Math.max(0, Math.round(startOffset)),
    endOffset: Math.max(0, Math.round(endOffset)),
    excerpt: normalizeExcerpt(raw.excerpt),
  };

  if (typeof raw.selectionId === "string" && raw.selectionId) {
    annotation.selectionId = raw.selectionId;
  }
  return annotation;
}

function normalizeEpubAnnotation(raw, base) {
  const cfi = typeof raw.cfi === "string" ? raw.cfi.trim() : "";
  if (!cfi) return null;

  const index = Number(raw.index);
  const annotation = {
    ...base,
    source: typeof raw.source === "string" && raw.source ? raw.source : "book",
    cfi,
    index: Number.isFinite(index) && index >= 0 ? Math.round(index) : 0,
    excerpt: normalizeExcerpt(raw.excerpt),
  };

  if (typeof raw.chapter === "string" && raw.chapter.trim()) {
    annotation.chapter = raw.chapter.trim().slice(0, 200);
  }
  return annotation;
}

/**
 * Normaliza una anotación antes de guardarla o al recuperarla de localStorage.
 * Las anotaciones de búsqueda son efímeras y nunca se persisten.
 */
export function normalizeStoredAnnotation(raw, now = Date.now()) {
  if (!raw || typeof raw !== "object") return null;
  if (raw.source === "search") return null;
  if (!ANNOTATION_TOOLS.has(raw.tool)) return null;

  const base = {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : createAnnotationId(),
    tool: raw.tool,
    color: normalizeColor(raw.color, raw.tool),
    thickness: normalizeThickness(raw.thickness, raw.tool),
    createdAt: normalizeTimestamp(raw.createdAt, now),
  };

  if (typeof raw.cfi === "string" && raw.cfi.trim()) {
    return normalizeEpubAnnotation(raw, base);
  }
  return normalizePdfAnnotation(raw, base);
}

function normalizeAnnotations(list) {
  if (!Array.isArray(list)) return [];
  const now = Date.now();
  const result = [];
  const seenIds = new Set();
  for (const item of list) {
    const annotation = normalizeStoredAnnotation(item, now);
    if (!annotation) continue;
    if (seenIds.has(annotation.id)) annotation.id = createAnnotationId();
    seenIds.add(annotation.id);
    result.push(annotation);
  }
  return result;
}

function resolveDocument(file, docType) {
  if (file) {
    return { file, docType: docType === "epub" ? "epub" : "pdf" };
  }
  return getActiveDocument();
}

export function loadAnnotations(file, docType) {
  const storage = getStorage();
  const doc = resolveDocument(file, docType);
  if (!storage || !doc) return [];

  try {
    const raw = storage.getItem(storageKey(makeDocumentKey(doc.file, doc.docType)));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.annotations)
        ? parsed.annotations
        : [];
    return normalizeAnnotations(list);
  } catch {
    return [];
  }
}

export function saveAnnotations(file, docType, list) {
  const normalized = normalizeAnnotations(list);
  const storage = getStorage();
  const doc = resolveDocument(file, docType);
  if (!storage || !doc) return normalized;

  try {
    const key = storageKey(makeDocumentKey(doc.file, doc.docType));
    if (normalized.length === 0) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(normalized));
  } catch {
    // localStorage puede estar lleno o deshabilitado; no debe romper la lectura.
  }
  return normalized;
}

export function clearAnnotationsFor(file, docType) {
  const storage = getStorage();
  const doc = resolveDocument(file, docType);
  if (!storage || !doc) return false;
  try {
    storage.removeItem(storageKey(makeDocumentKey(doc.file, doc.docType)));
    return true;
  } catch {
    return false;
  }
}

export function loadActiveAnnotations() {
  const doc = getActiveDocument();
  if (!doc) return [];
  return loadAnnotations(doc.file, doc.docType);
}

export function saveActiveAnnotations(list) {
  const doc = getActiveDocument();
  if (!doc) return normalizeAnnotations(list);
  return saveAnnotations(doc.file, doc.docType, list);
}
