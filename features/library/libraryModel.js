/**
 * Modelo puro de la biblioteca: formatos, metadatos, progreso, filtros y
 * Portadas de respaldo. Sin DOM ni almacenamiento para facilitar pruebas.
 */

import { getLocale, t } from "../../shared/i18n/index.js";
import { normalizeLibraryName } from "../../shared/storage/appSettings.js";

export const SUPPORTED_FORMATS = ["pdf", "epub", "mobi", "azw", "azw3", "fb2", "fbz", "cbz"];

const SUPPORTED_FORMAT_SET = new Set(SUPPORTED_FORMATS);

export const FORMAT_LABELS = {
  pdf: "PDF",
  epub: "EPUB",
  mobi: "MOBI",
  azw: "AZW",
  azw3: "AZW3",
  fb2: "FB2",
  fbz: "FBZ",
  cbz: "CBZ",
};

const FORMAT_MIME_TYPES = {
  pdf: "application/pdf",
  epub: "application/epub+zip",
  mobi: "application/x-mobipocket-ebook",
  azw: "application/vnd.amazon.ebook",
  azw3: "application/vnd.amazon.ebook",
  fb2: "application/x-fictionbook+xml",
  fbz: "application/x-zip-compressed-fb2",
  cbz: "application/vnd.comicbook+zip",
};

const LANGUAGE_PRIORITY = ["es", "spa", "und", "en", "eng"];
const STATUS_LABEL_KEYS = {
  unread: "library.bookStatus.unread",
  reading: "library.bookStatus.reading",
  finished: "library.bookStatus.finished",
};

export function cleanDisplayText(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeMetadataValue(value) {
  if (value == null) return "";
  if (typeof value === "string") return cleanDisplayText(value);
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      const text = normalizeMetadataValue(item);
      if (text) return text;
    }
    return "";
  }
  if (typeof value === "object") {
    if ("name" in value) {
      const name = normalizeMetadataValue(value.name);
      if (name) return name;
    }
    for (const language of LANGUAGE_PRIORITY) {
      if (language in value) {
        const text = normalizeMetadataValue(value[language]);
        if (text) return text;
      }
    }
    for (const item of Object.values(value)) {
      const text = normalizeMetadataValue(item);
      if (text) return text;
    }
  }
  return "";
}

function collectAuthors(value) {
  if (!value) return [];
  const entries = Array.isArray(value) ? value : [value];
  const authors = [];
  for (const entry of entries) {
    let name = "";
    if (typeof entry === "string") name = cleanDisplayText(entry);
    else if (entry && typeof entry === "object") {
      name = "name" in entry ? normalizeMetadataValue(entry.name) : normalizeMetadataValue(entry);
    }
    if (!name) continue;
    const duplicate = authors.some(
      (author) => author.toLocaleLowerCase(getLocale()) === name.toLocaleLowerCase(getLocale()),
    );
    if (!duplicate) authors.push(name);
  }
  return authors;
}

export function getFormatForFileName(fileName) {
  const lower = String(fileName || "").toLowerCase();
  if (lower.endsWith(".fb2.zip")) return "fbz";
  const dot = lower.lastIndexOf(".");
  if (dot < 0) return "";
  const extension = lower.slice(dot + 1);
  return SUPPORTED_FORMAT_SET.has(extension) ? extension : "";
}

export function isSupportedBookName(fileName) {
  return getFormatForFileName(fileName) !== "";
}

export function getDocTypeForFormat(format) {
  return format === "pdf" ? "pdf" : "epub";
}

export function getFormatLabel(format) {
  return FORMAT_LABELS[String(format || "").toLowerCase()] || String(format || "").toUpperCase();
}

export function getMimeTypeForFormat(format) {
  return FORMAT_MIME_TYPES[String(format || "").toLowerCase()] || "";
}

export function normalizeRelativePath(value) {
  return String(value || "")
    .replaceAll("\\", "/")
    .split("/")
    .map((part) => part.trim())
    .filter((part) => part && part !== "." && part !== "..")
    .join("/");
}

export function fallbackTitleFromFileName(fileName) {
  const base = String(fileName || "")
    .replace(/\.fb2\.zip$/i, "")
    .replace(/\.[a-z0-9]+$/i, "")
    .replaceAll("_", " ")
    .replace(/\s+/g, " ")
    .trim();
  return base || t("library.untitled");
}

export function extractBookMetadata(metadata, { fileName = "" } = {}) {
  const source = metadata && typeof metadata === "object" ? metadata : {};
  let title = normalizeMetadataValue(source.title);
  if (!title || (fileName && title.toLowerCase() === String(fileName).toLowerCase())) {
    title = fallbackTitleFromFileName(fileName);
  }
  const authors = collectAuthors(
    source.author ?? source.creator ?? source.contributor ?? source.translator,
  );
  return {
    title: title || t("library.untitled"),
    author: authors.join(", "),
  };
}

export function getLibraryDisplayName(libraryName) {
  return normalizeLibraryName(libraryName) || t("library.title");
}

export function sanitizeCollectionName(name) {
  return cleanDisplayText(name)
    .replace(/[\p{Cc}]/gu, "")
    .slice(0, 60)
    .trim();
}

export function makeBookId(sourceId, relativePath) {
  return `${sourceId}::${normalizeRelativePath(relativePath)}`;
}

export function progressFileFromBook(book) {
  return {
    name: book?.fileName || "document",
    size: Number(book?.fileSize) || 0,
    lastModified: Number(book?.lastModified) || 0,
  };
}

export function getBookProgressInfo(book, progress) {
  const fraction = Number(progress?.fraction);
  const page = Math.max(0, Math.round(Number(progress?.page) || 0));
  const total = Number(book?.totalPages);
  let percent = 0;

  if (Number.isFinite(fraction) && fraction > 0) {
    percent = Math.min(1, fraction);
  } else if (Number.isFinite(total) && total > 1 && page > 1) {
    percent = Math.min(1, (page - 1) / (total - 1));
  }

  const finished = percent >= 0.995;
  const started = percent > 0.005 || page > 1 || Boolean(book?.lastOpenedAt);
  const status = finished ? "finished" : started ? "reading" : "unread";

  return {
    percent,
    percentLabel: Math.round(percent * 100),
    status,
    finished,
    started,
  };
}

export function getStatusLabel(status) {
  return t(STATUS_LABEL_KEYS[status] || STATUS_LABEL_KEYS.unread);
}

export function normalizeSearchText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase(getLocale())
    .replace(/\s+/g, " ")
    .trim();
}

export function compareLibraryText(a, b) {
  return String(a || "").localeCompare(String(b || ""), getLocale(), {
    numeric: true,
    sensitivity: "base",
  });
}

export function sortLibraryBooks(books, sortBy = "recent") {
  const list = Array.isArray(books) ? [...books] : [];
  const byTitle = (a, b) => compareLibraryText(a.title, b.title);

  list.sort((a, b) => {
    if (sortBy === "title") return byTitle(a, b) || compareLibraryText(a.author, b.author);
    if (sortBy === "author") {
      return compareLibraryText(a.author, b.author) || byTitle(a, b);
    }
    if (sortBy === "progress") {
      const diff = (b.progressInfo?.percent || 0) - (a.progressInfo?.percent || 0);
      return diff || byTitle(a, b);
    }
    if (sortBy === "added") {
      return (b.addedAt || 0) - (a.addedAt || 0) || byTitle(a, b);
    }
    return (
      (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0) ||
      (b.addedAt || 0) - (a.addedAt || 0) ||
      byTitle(a, b)
    );
  });

  return list;
}

export function filterLibraryBooks(
  books,
  { filter = "all", search = "", collectionId = null } = {},
) {
  const query = normalizeSearchText(search);
  const list = Array.isArray(books) ? books : [];

  return list.filter((book) => {
    if (query) {
      const haystack = normalizeSearchText(
        `${book.title || ""} ${book.author || ""} ${book.fileName || ""}`,
      );
      if (!haystack.includes(query)) return false;
    }
    if (filter === "reading") return book.progressInfo?.status === "reading";
    if (filter === "favorites") return Boolean(book.favorite);
    if (filter === "collections") {
      return collectionId ? (book.collectionIds || []).includes(collectionId) : true;
    }
    return true;
  });
}

export function getVisibleBooks(books, options = {}) {
  return sortLibraryBooks(filterLibraryBooks(books, options), options.sort || "recent");
}

export function getContinueReadingBook(books) {
  const candidates = (Array.isArray(books) ? books : []).filter(
    (book) => book.progressInfo?.status === "reading",
  );
  candidates.sort(
    (a, b) => (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0) || (b.addedAt || 0) - (a.addedAt || 0),
  );
  return candidates[0] || null;
}

export function countLibraryFilters(books) {
  const list = Array.isArray(books) ? books : [];
  return {
    all: list.length,
    reading: list.filter((book) => book.progressInfo?.status === "reading").length,
    favorites: list.filter((book) => book.favorite).length,
  };
}

export function hashString(value) {
  let hash = 2166136261;
  const text = String(value ?? "");
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function getBookInitials(title) {
  const words = String(title || "")
    .split(/\s+/)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter(Boolean);
  if (!words.length) return "?";
  return words
    .slice(0, 2)
    .map((word) => Array.from(word)[0].toLocaleUpperCase(getLocale()))
    .join("");
}

export function getCoverPalette(seed) {
  const hash = hashString(seed);
  const hue = hash % 360;
  const secondHue = (hue + 28 + (hash % 50)) % 360;
  return {
    hue,
    secondHue,
    initials: getBookInitials(seed),
  };
}
