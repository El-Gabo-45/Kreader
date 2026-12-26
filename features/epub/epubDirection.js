/**
 * Detección de la dirección de lectura de un EPUB.
 *
 * Prioridad:
 *   1. Metadatos explícitos (`page-progression-direction` / `book.dir`).
 *   2. `writing-mode: vertical-rl` del documento.
 *   3. `direction: rtl` ya calculado en el documento.
 *   4. Idioma del libro (japonés, chino, coreano y idiomas RTL).
 */

const CJK_RTL_LANGUAGES = new Set(["ja", "zh", "ko", "kr"]);

const RTL_LANGUAGE_FALLBACK = new Set([
  "ar",
  "arc",
  "dv",
  "fa",
  "ha",
  "he",
  "iw",
  "khw",
  "ks",
  "ku",
  "ps",
  "sd",
  "ug",
  "ur",
  "yi",
]);

function normalizeDirectionValue(value) {
  const text = String(value ?? "")
    .trim()
    .toLowerCase();
  if (!text) return null;
  if (text === "rtl" || text === "right-to-left" || text === "righttoleft") return "rtl";
  if (text === "ltr" || text === "left-to-right" || text === "lefttoright") return "ltr";
  return null;
}

export function normalizeLanguageList(value) {
  if (value == null) return [];
  if (typeof value === "string") {
    return value
      .split(/[,\s]+/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  if (Array.isArray(value)) {
    return value.flatMap((item) => normalizeLanguageList(item));
  }
  if (typeof value === "object") {
    if (value.value != null) return normalizeLanguageList(value.value);
    if (value.language != null) return normalizeLanguageList(value.language);
  }
  return [];
}

export function getPrimaryLanguage(tag) {
  const clean = String(tag || "")
    .trim()
    .replace(/_/g, "-");
  if (!clean) return "";
  try {
    const locale = new Intl.Locale(clean);
    if (locale.language) return locale.language.toLowerCase();
  } catch {
    // Etiquetas antiguas o incompletas: usar el prefijo básico.
  }
  return clean.split("-")[0].toLowerCase();
}

export function isRightToLeftLanguage(value) {
  const tags = normalizeLanguageList(value);
  for (const tag of tags) {
    const primary = getPrimaryLanguage(tag);
    if (!primary) continue;
    if (CJK_RTL_LANGUAGES.has(primary)) return true;
    try {
      const locale = new Intl.Locale(tag.replace(/_/g, "-"));
      const direction = (locale.getTextInfo?.() ?? locale.textInfo)?.direction;
      if (direction === "rtl") return true;
    } catch {
      // Continuar con la lista de respaldo.
    }
    if (RTL_LANGUAGE_FALLBACK.has(primary)) return true;
  }
  return false;
}

export function getBookLanguage(book) {
  return (
    book?.metadata?.language ??
    book?.metadata?.languages ??
    book?.language ??
    book?.languages ??
    null
  );
}

export function getExplicitPageProgression(book) {
  const candidates = [
    book?.dir,
    book?.pageProgressionDirection,
    book?.page_progression_direction,
    book?.rendition?.pageProgressionDirection,
    book?.rendition?.page_progression_direction,
    book?.rendition?.direction,
    book?.metadata?.pageProgressionDirection,
    book?.metadata?.page_progression_direction,
  ];
  for (const candidate of candidates) {
    const direction = normalizeDirectionValue(candidate);
    if (direction) return direction;
  }
  return null;
}

export function getDocumentWritingMode(doc) {
  if (!doc || typeof doc !== "object") return "";
  try {
    const view = doc.defaultView || globalThis;
    const bodyStyle = doc.body ? view.getComputedStyle?.(doc.body) : null;
    const rootStyle = doc.documentElement ? view.getComputedStyle?.(doc.documentElement) : null;
    const mode = bodyStyle?.writingMode || rootStyle?.writingMode || "";
    return String(mode).trim().toLowerCase();
  } catch {
    return "";
  }
}

export function getDocumentDirection(doc) {
  if (!doc || typeof doc !== "object") return "";
  try {
    const rootDir = normalizeDirectionValue(doc.documentElement?.getAttribute?.("dir"));
    const bodyDir = normalizeDirectionValue(doc.body?.getAttribute?.("dir"));
    const view = doc.defaultView || globalThis;
    const computed = normalizeDirectionValue(
      view.getComputedStyle?.(doc.body || doc.documentElement)?.direction,
    );
    return computed || bodyDir || rootDir || "";
  } catch {
    return "";
  }
}

export function resolveEpubDirection({ book = null, doc = null } = {}) {
  const explicit = getExplicitPageProgression(book);
  const writingMode = getDocumentWritingMode(doc);
  const vertical = writingMode === "vertical-rl" || writingMode === "vertical-lr";

  if (explicit) {
    return {
      direction: explicit,
      rtl: explicit === "rtl",
      vertical,
      source: "metadata",
      explicit,
    };
  }

  if (writingMode === "vertical-rl") {
    return {
      direction: "rtl",
      rtl: true,
      vertical: true,
      source: "writing-mode",
      explicit: null,
    };
  }

  if (writingMode === "vertical-lr") {
    return {
      direction: "ltr",
      rtl: false,
      vertical: true,
      source: "writing-mode",
      explicit: null,
    };
  }

  if (getDocumentDirection(doc) === "rtl") {
    return {
      direction: "rtl",
      rtl: true,
      vertical,
      source: "document",
      explicit: null,
    };
  }

  if (isRightToLeftLanguage(getBookLanguage(book))) {
    return {
      direction: "rtl",
      rtl: true,
      vertical,
      source: "language",
      explicit: null,
    };
  }

  return {
    direction: "ltr",
    rtl: false,
    vertical,
    source: "default",
    explicit: null,
  };
}

/**
 * Fuerza la dirección en el documento de una sección antes de que el paginador
 * calcule su layout. Para RTL se aplica a `html` y `body` porque foliate lee
 * `body.dir` con prioridad.
 */
export function applyEpubDirectionToDocument(doc, detection) {
  if (!doc?.documentElement || !detection?.direction) return detection;
  const root = doc.documentElement;
  const body = doc.body;

  // En los documentos verticales el flujo lo controla `writing-mode`. Forzar
  // `dir="rtl"` ahí hace que el paginador de foliate use desplazamientos
  // negativos sobre `scrollTop` (imposibles), dejando el libro bloqueado.
  const writingMode = getDocumentWritingMode(doc);
  if (detection.vertical || writingMode.startsWith("vertical-")) return detection;
  const force = detection.source === "metadata" || detection.direction === "rtl";

  if (detection.direction === "rtl") {
    if (force) {
      if (root.getAttribute("dir") !== "rtl") root.setAttribute("dir", "rtl");
      if (body && body.getAttribute("dir") !== "rtl") body.setAttribute("dir", "rtl");
      if (root.style?.setProperty && !isRtlComputed(doc, root)) {
        root.style.setProperty("direction", "rtl");
      }
    }
    return detection;
  }

  if (detection.source === "metadata" && detection.direction === "ltr") {
    if (root.getAttribute("dir") !== "ltr") root.setAttribute("dir", "ltr");
    if (body && body.getAttribute("dir") !== "ltr") body.setAttribute("dir", "ltr");
  }
  return detection;
}

function isRtlComputed(doc, root) {
  try {
    const view = doc.defaultView || globalThis;
    return view.getComputedStyle?.(doc.body || root)?.direction === "rtl";
  } catch {
    return false;
  }
}
