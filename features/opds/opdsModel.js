/**
 * Modelo puro de OPDS: normalización de URLs y catálogos, detección de
 * formatos descargables y análisis de feeds Atom/XML y OPDS 2 JSON.
 */

import {
  getFormatForFileName,
  getFormatLabel,
  isSupportedBookName,
} from "../library/libraryModel.js";

export class OpdsError extends Error {
  constructor(code, message, options) {
    super(message, options);
    this.name = "OpdsError";
    this.code = code;
  }
}

const MIME_FORMATS = {
  "application/pdf": "pdf",
  "application/x-pdf": "pdf",
  "application/epub+zip": "epub",
  "application/x-mobipocket-ebook": "mobi",
  "application/vnd.amazon.ebook": "azw",
  "application/vnd.amazon.mobi8-ebook": "azw3",
  "application/x-fictionbook+xml": "fb2",
  "application/x-fictionbook": "fb2",
  "application/x-zip-compressed-fb2": "fbz",
  "application/vnd.comicbook+zip": "cbz",
  "application/x-cbz": "cbz",
};

export function getFormatFromMediaType(type) {
  const base = String(type || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (!base) return "";
  if (MIME_FORMATS[base]) return MIME_FORMATS[base];
  if (base.includes("epub")) return "epub";
  if (base.includes("pdf")) return "pdf";
  if (base.includes("comicbook") || base.includes("cbz")) return "cbz";
  if (base.includes("mobipocket")) return "mobi";
  if (base.includes("fictionbook")) return "fb2";
  return "";
}

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function pathNameFromUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const withoutFragment = raw.split("#")[0];
  const withoutQuery = withoutFragment.split("?")[0];
  if (!withoutQuery) return "";
  try {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(withoutQuery)) {
      const url = new URL(withoutQuery);
      return safeDecode(url.pathname.split("/").pop() || "");
    }
  } catch {
    // Seguimos con el recorte manual.
  }
  return safeDecode(withoutQuery.split("/").pop() || "");
}

export function getFormatForLink(link) {
  if (!link) return "";
  const fromType = getFormatFromMediaType(link.type);
  if (fromType) return fromType;
  const name = link.href ? pathNameFromUrl(link.href) : "";
  if (name && isSupportedBookName(name)) return getFormatForFileName(name);
  if (link.title) {
    const titleName = `${link.title}`.trim();
    if (isSupportedBookName(titleName)) return getFormatForFileName(titleName);
  }
  return "";
}

export function resolveUrl(href, baseUrl = "") {
  const value = String(href ?? "").trim();
  if (!value) return "";
  try {
    if (baseUrl) return new URL(value, baseUrl).href;
    return new URL(value).href;
  } catch {
    return value;
  }
}

export function normalizeCatalogUrl(input) {
  const raw = String(input ?? "").trim();
  if (!raw) throw new OpdsError("invalid", "Escribe la URL del catálogo OPDS.");
  let candidate = raw;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) {
    const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])(?::|\/|$)/i.test(candidate);
    candidate = `${isLocal ? "http" : "https"}://${candidate}`;
  }
  let url;
  try {
    url = new URL(candidate);
  } catch {
    throw new OpdsError("invalid", "La URL del catálogo OPDS no es válida.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new OpdsError("invalid", "El catálogo OPDS debe usar una URL http o https.");
  }
  return url.href;
}

export function deriveCatalogName(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, "") || "Catálogo OPDS";
  } catch {
    return "Catálogo OPDS";
  }
}

function normalizeLink(link, baseUrl) {
  if (!link || typeof link !== "object") return null;
  const rawHref = link.href ?? link.url ?? "";
  const href = resolveUrl(rawHref, baseUrl);
  if (!href) return null;
  const relValue = Array.isArray(link.rel) ? link.rel.join(" ") : link.rel;
  return {
    rel: String(relValue || "").trim(),
    href,
    type: String(link.type || link.mediaType || "").trim(),
    title: String(link.title || "").trim(),
  };
}

function normalizeJsonLinks(links, baseUrl) {
  if (!Array.isArray(links)) return [];
  return links.map((link) => normalizeLink(link, baseUrl)).filter(Boolean);
}

function isNavigationLink(link) {
  const rel = String(link.rel || "").toLowerCase();
  const type = String(link.type || "").toLowerCase();
  if (rel.includes("acquisition")) return false;
  if (rel.includes("subsection")) return true;
  if (type.includes("profile=opds-catalog") || type.includes("opds-catalog")) return true;
  if (type.includes("opds+json")) return true;
  if (type.includes("application/atom+xml")) return true;
  if (type.includes("application/opds")) return true;
  return false;
}

function isAcquisitionLink(link) {
  const rel = String(link.rel || "").toLowerCase();
  return rel.includes("acquisition");
}

function classifyLinks(links) {
  const navigation = [];
  const acquisitions = [];
  const other = [];
  for (const link of links || []) {
    if (isAcquisitionLink(link)) {
      const format = getFormatForLink(link);
      if (format) {
        acquisitions.push({
          ...link,
          format,
          formatLabel: getFormatLabel(format),
        });
      } else {
        other.push(link);
      }
      continue;
    }
    if (isNavigationLink(link)) {
      navigation.push(link);
      continue;
    }
    other.push(link);
  }
  return { navigation, acquisitions, other };
}

function normalizeEntry({
  id = "",
  title = "",
  author = "",
  summary = "",
  updated = "",
  links = [],
}) {
  const { navigation, acquisitions, other } = classifyLinks(links);
  const cleanTitle =
    String(title || "")
      .replace(/\s+/g, " ")
      .trim() || "Sin título";
  return {
    id: String(id || cleanTitle),
    title: cleanTitle,
    author: String(author || "")
      .replace(/\s+/g, " ")
      .trim(),
    summary: String(summary || "")
      .replace(/\s+/g, " ")
      .trim(),
    updated: String(updated || "").trim(),
    links,
    navigation,
    acquisitions,
    other,
    kind: acquisitions.length ? "publication" : navigation.length ? "navigation" : "other",
  };
}

// --- Atom / XML ----------------------------------------------------------

function localNameOf(node) {
  return String(node?.localName || node?.nodeName || "")
    .split(":")
    .pop()
    .toLowerCase();
}

function getElementsByLocalName(root, name) {
  if (!root) return [];
  const wanted = name.toLowerCase();
  const namespaceList = root.getElementsByTagNameNS?.("*", wanted);
  if (namespaceList?.length) return Array.from(namespaceList);
  return Array.from(root.getElementsByTagName?.(name) || []).filter(
    (node) => localNameOf(node) === wanted,
  );
}

function childElementsByLocalName(root, name) {
  const wanted = name.toLowerCase();
  return Array.from(root?.childNodes || []).filter(
    (node) => node.nodeType === 1 && localNameOf(node) === wanted,
  );
}

function firstChildText(root, name) {
  const child = childElementsByLocalName(root, name)[0];
  return child ? String(child.textContent || "").trim() : "";
}

function parseXmlLinks(element, baseUrl) {
  return childElementsByLocalName(element, "link")
    .map((node) =>
      normalizeLink(
        {
          rel: node.getAttribute("rel") || "",
          href: node.getAttribute("href") || "",
          type: node.getAttribute("type") || "",
          title: node.getAttribute("title") || "",
        },
        baseUrl,
      ),
    )
    .filter(Boolean);
}

function parseXmlAuthor(entry) {
  const authorNode = childElementsByLocalName(entry, "author")[0];
  if (!authorNode) return firstChildText(entry, "creator");
  const name = firstChildText(authorNode, "name");
  return name || String(authorNode.textContent || "").trim();
}

function parseAtomFeed(xmlText, baseUrl) {
  if (typeof DOMParser === "undefined") {
    throw new OpdsError("unsupported", "El navegador no puede leer catálogos XML OPDS.");
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, "application/xml");
  const parserError = doc.getElementsByTagName("parsererror")?.[0];
  if (parserError) {
    throw new OpdsError("invalid", "El catálogo OPDS no contiene XML válido.");
  }
  const feedNode = doc.documentElement;
  if (!feedNode || localNameOf(feedNode) !== "feed") {
    throw new OpdsError("invalid", "El archivo no es un feed OPDS válido.");
  }

  const feedLinks = parseXmlLinks(feedNode, baseUrl);
  const entries = childElementsByLocalName(feedNode, "entry").map((entryNode) => {
    const links = parseXmlLinks(entryNode, baseUrl);
    return normalizeEntry({
      id: firstChildText(entryNode, "id"),
      title: firstChildText(entryNode, "title"),
      author: parseXmlAuthor(entryNode),
      summary: firstChildText(entryNode, "summary") || firstChildText(entryNode, "content"),
      updated: firstChildText(entryNode, "updated") || firstChildText(entryNode, "published"),
      links,
    });
  });

  return {
    title: firstChildText(feedNode, "title") || "Catálogo OPDS",
    id: firstChildText(feedNode, "id"),
    updated: firstChildText(feedNode, "updated"),
    links: feedLinks,
    entries,
    url: baseUrl || "",
  };
}

// --- OPDS 2 JSON ---------------------------------------------------------

function localizedText(value) {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number") return String(value).trim();
  if (Array.isArray(value)) {
    for (const item of value) {
      const text = localizedText(item);
      if (text) return text;
    }
    return "";
  }
  if (typeof value === "object") {
    for (const language of ["es", "es-ES", "en", "en-US"]) {
      if (language in value) {
        const text = localizedText(value[language]);
        if (text) return text;
      }
    }
    for (const item of Object.values(value)) {
      const text = localizedText(item);
      if (text) return text;
    }
  }
  return "";
}

function authorText(value) {
  if (value == null) return "";
  const list = Array.isArray(value) ? value : [value];
  const names = [];
  for (const item of list) {
    const text =
      typeof item === "string"
        ? item
        : item && typeof item === "object"
          ? localizedText(item.name ?? item.title ?? item)
          : "";
    const clean = String(text || "").trim();
    if (clean && !names.includes(clean)) names.push(clean);
  }
  return names.join(", ");
}

function collectJsonGroup(group, baseUrl, outEntries, depth = 0) {
  if (!group || typeof group !== "object" || depth > 8) return;
  for (const item of Array.isArray(group.navigation) ? group.navigation : []) {
    if (!item || typeof item !== "object") continue;
    const nested =
      item.publications || item.navigation || item.groups || (item.links && !item.href);
    if (nested) {
      collectJsonGroup(item, baseUrl, outEntries, depth + 1);
      continue;
    }
    const href = item.href ?? item.url;
    if (!href) continue;
    const link = normalizeLink(
      {
        rel: item.rel || "subsection",
        href,
        type: item.type || "",
        title: localizedText(item.title),
      },
      baseUrl,
    );
    if (!link) continue;
    outEntries.push(
      normalizeEntry({
        id: item.id || "",
        title: localizedText(item.title) || localizedText(item.metadata?.title) || link.href,
        summary: localizedText(item.metadata?.description) || localizedText(item.summary),
        links: [link],
      }),
    );
  }

  for (const publication of Array.isArray(group.publications) ? group.publications : []) {
    if (!publication || typeof publication !== "object") continue;
    const metadata = publication.metadata || {};
    const links = normalizeJsonLinks(publication.links, baseUrl);
    outEntries.push(
      normalizeEntry({
        id: publication.id || metadata.identifier || "",
        title: localizedText(metadata.title) || localizedText(metadata.name),
        author: authorText(metadata.author ?? metadata.authors ?? metadata.creator),
        summary:
          localizedText(metadata.description) ||
          localizedText(metadata.summary) ||
          localizedText(metadata.subtitle),
        updated: localizedText(metadata.modified ?? metadata.updated),
        links,
      }),
    );
  }

  for (const subGroup of Array.isArray(group.groups) ? group.groups : []) {
    collectJsonGroup(subGroup, baseUrl, outEntries, depth + 1);
  }
}

function parseJsonFeed(jsonText, baseUrl) {
  let data;
  try {
    data = JSON.parse(jsonText);
  } catch {
    throw new OpdsError("invalid", "El catálogo OPDS no contiene JSON válido.");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new OpdsError("invalid", "El archivo no es un catálogo OPDS válido.");
  }
  const looksLikeOpds =
    data.publications || data.navigation || data.groups || data.metadata || data.links;
  if (!looksLikeOpds) {
    throw new OpdsError("invalid", "El archivo no es un catálogo OPDS válido.");
  }

  const entries = [];
  collectJsonGroup(data, baseUrl, entries);
  return {
    title: localizedText(data.metadata?.title) || "Catálogo OPDS",
    id: localizedText(data.metadata?.identifier) || String(data.id || ""),
    updated: localizedText(data.metadata?.modified ?? data.metadata?.updated),
    links: normalizeJsonLinks(data.links, baseUrl),
    entries,
    url: baseUrl || "",
  };
}

export function parseOpdsFeed(input, { contentType = "", baseUrl = "" } = {}) {
  const text = String(input ?? "").trim();
  if (!text) throw new OpdsError("invalid", "El catálogo OPDS está vacío.");
  const type = String(contentType || "").toLowerCase();
  const looksJson = text.startsWith("{") || text.startsWith("[");
  const isJson = type.includes("json") || type.includes("opds+json") || (!type && looksJson);
  if (isJson) return parseJsonFeed(text, baseUrl);
  return parseAtomFeed(text, baseUrl);
}
