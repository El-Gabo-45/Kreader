/**
 * Catálogo compartido de formatos de documento.
 * No depende de la biblioteca, OPDS, DOM ni almacenamiento.
 */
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
