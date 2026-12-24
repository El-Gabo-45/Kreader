/**
 * Utilidades puras para el menú de navegación (páginas y títulos de capítulos).
 */

import { t } from "../../shared/i18n/index.js";

export function clampPageNumber(page, totalPages) {
  const total = Number.isFinite(totalPages) && totalPages > 0 ? Math.round(totalPages) : 1;
  const value = Number.isFinite(page) ? Math.round(page) : 1;
  return Math.min(Math.max(value, 1), total);
}

/**
 * Aplana un árbol de TOC (EPUB: label/href/subitems) o de outline PDF
 * (title/dest/items) conservando la profundidad para mostrarlo indentado.
 */
export function flattenTocEntries(items, { depth = 0, maxDepth = 12 } = {}) {
  if (!Array.isArray(items) || depth > maxDepth) return [];
  const entries = [];

  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const rawLabel = item.label ?? item.title ?? "";
    const label = String(rawLabel).trim() || t("common.untitled");
    const href = typeof item.href === "string" && item.href ? item.href : null;
    const dest = item.dest ?? null;

    entries.push({ label, href, dest, depth });

    const children = Array.isArray(item.subitems)
      ? item.subitems
      : Array.isArray(item.items)
        ? item.items
        : Array.isArray(item.children)
          ? item.children
          : [];
    if (children.length) {
      entries.push(...flattenTocEntries(children, { depth: depth + 1, maxDepth }));
    }
  }

  return entries;
}

export function isEditableTarget(target) {
  if (!target || typeof target !== "object") return false;
  const tag = typeof target.tagName === "string" ? target.tagName.toUpperCase() : "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  if (typeof target.closest === "function") {
    if (target.closest('[contenteditable="true"], [contenteditable=""]')) return true;
    if (target.closest('[role="textbox"]')) return true;
  }
  return false;
}

export function isInteractiveTarget(target) {
  if (!target || typeof target !== "object") return false;
  if (isEditableTarget(target)) return true;
  if (typeof target.closest !== "function") return false;
  return Boolean(
    target.closest("button, a[href], summary, [role='button'], [role='link'], [role='menuitem']"),
  );
}
