/**
 * Miniaturas HTML seguras de secciones EPUB para el menú lateral: poda el DOM
 * y comparte la carga de cada sección entre aperturas del submenú.
 */

const EPUB_PREVIEW_MAX_CHARS = 2400;
const EPUB_PREVIEW_MAX_BLOCKS = 24;
const EPUB_PREVIEW_MAX_ELEMENTS = 120;
const EPUB_PREVIEW_SKIP_TAGS = new Set(["script", "iframe", "object", "embed"]);
const EPUB_PREVIEW_LEAF_TAGS = new Set(["img", "svg", "video", "canvas"]);
const EPUB_PREVIEW_VOID_TAGS = new Set(["br", "hr", "wbr"]);
const EPUB_PREVIEW_INLINE_TAGS = new Set([
  "a",
  "abbr",
  "b",
  "bdi",
  "bdo",
  "cite",
  "code",
  "data",
  "del",
  "dfn",
  "em",
  "i",
  "ins",
  "kbd",
  "mark",
  "q",
  "ruby",
  "rp",
  "rt",
  "s",
  "samp",
  "small",
  "span",
  "strong",
  "sub",
  "sup",
  "time",
  "u",
  "var",
]);

function prunePreviewNode(node, budget) {
  if (node.nodeType === 3) {
    const text = node.textContent || "";
    if (!text) return false;
    if (!text.trim()) return true;
    const remaining = EPUB_PREVIEW_MAX_CHARS - budget.chars;
    if (remaining <= 0) {
      budget.done = true;
      return false;
    }
    if (text.length > remaining) {
      node.textContent = text.slice(0, remaining);
      budget.chars = EPUB_PREVIEW_MAX_CHARS;
      budget.done = true;
    } else {
      budget.chars += text.length;
    }
    return true;
  }
  if (node.nodeType !== 1) return false;

  const tag = node.localName?.toLowerCase() ?? "";
  if (tag === "style") return true;
  if (EPUB_PREVIEW_SKIP_TAGS.has(tag)) return false;
  if (budget.elements >= EPUB_PREVIEW_MAX_ELEMENTS) {
    budget.done = true;
    return false;
  }
  budget.elements += 1;

  if (EPUB_PREVIEW_LEAF_TAGS.has(tag)) {
    budget.blocks += 1;
    if (budget.blocks > EPUB_PREVIEW_MAX_BLOCKS) {
      budget.done = true;
      return false;
    }
    return true;
  }
  if (EPUB_PREVIEW_VOID_TAGS.has(tag)) return true;

  if (!EPUB_PREVIEW_INLINE_TAGS.has(tag)) {
    budget.blocks += 1;
    if (budget.blocks > EPUB_PREVIEW_MAX_BLOCKS) {
      budget.done = true;
      return false;
    }
  }

  let keptChild = false;
  for (const child of Array.from(node.childNodes)) {
    if (budget.done) {
      child.remove();
      continue;
    }
    if (prunePreviewNode(child, budget)) keptChild = true;
    else child.remove();
  }
  return keptChild;
}

export function createEpubPreviewMarkup(html) {
  if (!html) return "";
  try {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const body = doc.body;
    if (!body) return html;
    const budget = { chars: 0, blocks: 0, elements: 0, done: false };
    for (const child of Array.from(body.childNodes)) {
      if (budget.done || !prunePreviewNode(child, budget)) child.remove();
    }
    return `<!DOCTYPE html>${doc.documentElement.outerHTML}`;
  } catch {
    return html;
  }
}

// Caché de secciones cargadas para las miniaturas. Se comparte entre aperturas
// del submenú para reutilizar una carga pendiente y se libera al quedar en desuso.
const epubPreviewEntries = new Map();

function unloadEpubPreviewEntry(entry) {
  if (!entry?.loaded) return;
  entry.loaded = false;
  try {
    entry.section.unload?.();
  } catch {
    // ignorar errores al liberar la sección
  }
}

function disposeEpubPreviewEntry(entry) {
  if (!entry || entry.refs > 0 || entry.pending) return;
  if (epubPreviewEntries.get(entry.section) === entry) {
    epubPreviewEntries.delete(entry.section);
  }
}

export function releaseEpubPreviewEntry(entry) {
  if (!entry) return;
  entry.refs = Math.max(0, entry.refs - 1);
  if (entry.refs > 0) return;
  // Si la carga sigue pendiente se libera al terminar para no dejar recursos.
  if (entry.pending) return;
  entry.promise = null;
  unloadEpubPreviewEntry(entry);
  disposeEpubPreviewEntry(entry);
}

export function getEpubPreviewEntry(section) {
  let entry = epubPreviewEntries.get(section);
  if (!entry) {
    entry = { section, refs: 0, loaded: false, pending: false, promise: null };
    epubPreviewEntries.set(section, entry);
  }
  return entry;
}

export function getEpubPreviewPromise(entry) {
  if (!entry.promise) {
    entry.pending = true;
    entry.promise = (async () => {
      try {
        const src = await entry.section.load?.();
        entry.loaded = true;
        if (!src) return { src: "", markup: "" };
        if (entry.refs === 0) return { src, markup: "" };

        let markup = "";
        try {
          if (typeof fetch === "function") {
            const response = await fetch(src);
            if (response?.ok) {
              markup = createEpubPreviewMarkup(await response.text());
            }
          }
        } catch {
          markup = "";
        }
        return { src, markup };
      } finally {
        entry.pending = false;
        if (entry.refs === 0) {
          entry.promise = null;
          unloadEpubPreviewEntry(entry);
          disposeEpubPreviewEntry(entry);
        }
      }
    })();
  }
  return entry.promise;
}

