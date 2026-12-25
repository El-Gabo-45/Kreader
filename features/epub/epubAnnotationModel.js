/**
 * Normalización y etiquetas de anotaciones EPUB.
 */

import { ANNOTATION_TOOLS, createAnnotationId } from "../../shared/annotations/geometry.js";
import { t } from "../../shared/i18n/index.js";

const MAX_EXCERPT_LENGTH = 200;

export function resolveDocumentIndex(doc, view) {
  const contents = view.renderer?.getContents?.() ?? [];
  const match = contents.find((entry) => entry?.doc === doc && typeof entry.index === "number");
  if (match) return match.index;
  return null;
}


export function normalizeInitialAnnotation(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (!ANNOTATION_TOOLS.has(raw.tool)) return null;
  const cfi = typeof raw.cfi === "string" ? raw.cfi.trim() : "";
  if (!cfi) return null;
  const index = Number(raw.index);
  const annotation = {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : createAnnotationId(),
    source: typeof raw.source === "string" && raw.source ? raw.source : "book",
    tool: raw.tool,
    color: typeof raw.color === "string" && raw.color ? raw.color : "#ffff00",
    thickness: Number.isFinite(Number(raw.thickness))
      ? Number(raw.thickness)
      : raw.tool === "underline"
        ? 2
        : 10,
    cfi,
    index: Number.isFinite(index) && index >= 0 ? Math.round(index) : 0,
    excerpt: typeof raw.excerpt === "string" ? raw.excerpt.slice(0, MAX_EXCERPT_LENGTH) : "",
    createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : Date.now(),
  };
  if (typeof raw.chapter === "string" && raw.chapter.trim()) {
    annotation.chapter = raw.chapter.trim().slice(0, 200);
  }
  return annotation;
}


export function resolveChapterLabel(view, index) {
  const label = view.getProgressOf?.(index)?.tocItem?.label;
  if (typeof label === "string" && label.trim()) return label.trim();
  if (typeof index === "number" && Number.isFinite(index)) {
    return t("annotations.sectionGroup", { section: index + 1 });
  }
  return t("annotations.book");
}

