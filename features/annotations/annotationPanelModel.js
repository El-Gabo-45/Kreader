/**
 * Lógica pura del panel de anotaciones: filtrado, agrupación por capítulo o
 * página y colapso de las piezas de una misma selección PDF.
 */

import { t } from "../../shared/i18n/index.js";

function getCollapseKey(annotation) {
  if (annotation.selectionId) return `selection:${annotation.selectionId}`;
  if (annotation.id) return `id:${annotation.id}`;
  if (annotation.cfi) return `cfi:${annotation.cfi}`;
  return `fallback:${annotation.page ?? ""}:${annotation.spanIndex ?? ""}:${
    annotation.startOffset ?? ""
  }:${annotation.endOffset ?? ""}`;
}

export function collapseAnnotationEntries(annotations) {
  if (!Array.isArray(annotations)) return [];
  const seen = new Set();
  const entries = [];
  for (const annotation of annotations) {
    if (!annotation || annotation.source === "search") continue;
    if (annotation.tool !== "highlight" && annotation.tool !== "underline") continue;
    const key = getCollapseKey(annotation);
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({ ...annotation, key });
  }
  return entries;
}

function matchesQuery(annotation, needle) {
  const haystack = [
    annotation.excerpt,
    annotation.chapter,
    annotation.page != null ? `page ${annotation.page}` : "",
    annotation.word,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return haystack.includes(needle);
}

export function filterAnnotationEntries(annotations, { tool = "all", query = "" } = {}) {
  const list = Array.isArray(annotations) ? annotations : [];
  const needle = String(query || "")
    .trim()
    .toLowerCase();
  return list.filter((annotation) => {
    if (!annotation || annotation.source === "search") return false;
    if (tool && tool !== "all" && annotation.tool !== tool) return false;
    if (!needle) return true;
    return matchesQuery(annotation, needle);
  });
}

function getGroupInfo(annotation, type) {
  if (type === "epub") {
    const indexNumber = Number(annotation.index);
    if (Number.isFinite(indexNumber) && indexNumber >= 0) {
      return {
        key: `section:${Math.round(indexNumber)}`,
        label:
          annotation.chapter ||
          t("annotations.sectionGroup", { section: Math.round(indexNumber) + 1 }),
        sortValue: Math.round(indexNumber),
      };
    }
    return {
      key: `chapter:${annotation.chapter || "book"}`,
      label: annotation.chapter || t("annotations.book"),
      sortValue: Number.MAX_SAFE_INTEGER,
    };
  }

  const pageNumber = Number(annotation.page);
  const page = Number.isFinite(pageNumber) && pageNumber >= 1 ? Math.round(pageNumber) : 1;
  return {
    key: `page:${page}`,
    label: t("annotations.pageGroup", { page }),
    sortValue: page,
  };
}

/**
 * Agrupa las anotaciones por capítulo (libros) o por página (PDF).
 * @returns {Array<{key:string, label:string, entries:Array<object>}>}
 */
export function groupAnnotationsByChapter(annotations, { type = "pdf" } = {}) {
  const docType = type === "epub" ? "epub" : "pdf";
  const entries = collapseAnnotationEntries(annotations);
  const groups = new Map();
  let order = 0;

  for (const entry of entries) {
    const info = getGroupInfo(entry, docType);
    let group = groups.get(info.key);
    if (!group) {
      group = {
        key: info.key,
        label: info.label,
        sortValue: info.sortValue,
        order: order++,
        entries: [],
      };
      groups.set(info.key, group);
    } else if (docType === "epub" && entry.chapter) {
      group.label = entry.chapter;
    }
    group.entries.push(entry);
  }

  return Array.from(groups.values())
    .sort((a, b) => a.sortValue - b.sortValue || a.order - b.order)
    .map(({ key, label, entries: groupEntries }) => ({
      key,
      label,
      entries: groupEntries,
    }));
}

export function getAnnotationDisplayText(annotation) {
  const excerpt = typeof annotation?.excerpt === "string" ? annotation.excerpt.trim() : "";
  if (excerpt) return excerpt;
  const page = Number(annotation?.page);
  if (Number.isFinite(page) && page >= 1)
    return t("annotations.pageGroup", { page: Math.round(page) });
  return annotation?.chapter || t("annotations.annotation");
}

export function getAnnotationTypeLabel(annotation) {
  return annotation?.tool === "underline"
    ? t("annotations.type.underline")
    : t("annotations.type.highlight");
}
