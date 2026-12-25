/**
 * Utilidades DOM y de formato compartidas por la interfaz de la biblioteca.
 */

import { getLocale, tCount } from "../../shared/i18n/index.js";

export function el(tag, className = "", text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null && text !== undefined) node.textContent = text;
  return node;
}

export function plural(count, key) {
  return tCount(key, count);
}

export function formatScanDate(timestamp) {
  if (!timestamp) return "";
  try {
    return new Intl.DateTimeFormat(getLocale(), { day: "numeric", month: "short" }).format(
      new Date(timestamp),
    );
  } catch {
    return "";
  }
}

export function isAbortError(error) {
  return error?.name === "AbortError";
}


