/**
 * Persistencia local de catálogos OPDS configurados por el usuario.
 */

import { deriveCatalogName, normalizeCatalogUrl } from "./opdsModel.js";

export const OPDS_CATALOGS_KEY = "kreader:opds-catalogs-v1";

function getDefaultStorage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

function normalizeCatalogRecord(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = String(raw.id || "").trim();
  if (!id) return null;
  let url;
  try {
    url = normalizeCatalogUrl(raw.url);
  } catch {
    return null;
  }
  const name = String(raw.name || "").trim() || deriveCatalogName(url);
  const addedAt = Number(raw.addedAt);
  return {
    id,
    name: name.slice(0, 80),
    url,
    addedAt: Number.isFinite(addedAt) && addedAt > 0 ? addedAt : 0,
  };
}

export function normalizeOpdsCatalogs(list) {
  if (!Array.isArray(list)) return [];
  const seenUrls = new Set();
  const seenIds = new Set();
  const result = [];
  for (const item of list) {
    const record = normalizeCatalogRecord(item);
    if (!record) continue;
    if (seenUrls.has(record.url) || seenIds.has(record.id)) continue;
    seenUrls.add(record.url);
    seenIds.add(record.id);
    result.push(record);
  }
  return result;
}

export function loadOpdsCatalogs(storage = getDefaultStorage()) {
  if (!storage) return [];
  try {
    const raw = storage.getItem(OPDS_CATALOGS_KEY);
    if (!raw) return [];
    return normalizeOpdsCatalogs(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveOpdsCatalogs(catalogs, storage = getDefaultStorage()) {
  const normalized = normalizeOpdsCatalogs(catalogs);
  if (storage) {
    try {
      storage.setItem(OPDS_CATALOGS_KEY, JSON.stringify(normalized));
    } catch {
      // El almacenamiento puede estar lleno o deshabilitado.
    }
  }
  return normalized;
}
