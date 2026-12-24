/**
 * Extracción de texto legible para TTS desde PDF.js, EPUB (foliate-js) y la
 * selección activa del lector.
 */

import { normalizeTtsText } from "./ttsText.js";
import { t } from "../../shared/i18n/index.js";
import { buildDomTextMap, sliceTextMapByRange } from "./ttsTextMap.js";
import {
  getSelectionRange,
  getVisibleRangeForRenderer,
  isSelectionVisibleForRenderer,
  resolvePdfPage,
} from "./ttsVisibility.js";

const BLOCK_TAGS = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "caption",
  "dd",
  "div",
  "dl",
  "dt",
  "figcaption",
  "figure",
  "footer",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "li",
  "main",
  "ol",
  "p",
  "pre",
  "section",
  "table",
  "tr",
  "ul",
]);

const SKIP_TAGS = new Set(["head", "noscript", "script", "style", "svg", "template"]);

function normalizeExtractedText(text) {
  return normalizeTtsText(text)
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function extractHtmlText(root) {
  if (!root) return "";
  let output = "";

  const visit = (node) => {
    if (!node) return;
    if (node.nodeType === 3) {
      output += node.nodeValue || "";
      return;
    }
    if (node.nodeType === 9) {
      visit(node.body || node.documentElement);
      return;
    }
    if (node.nodeType !== 1 && node.nodeType !== 11) return;

    const tag = String(node.tagName || "").toLowerCase();
    if (SKIP_TAGS.has(tag)) return;
    if (tag === "br") {
      output += "\n";
      return;
    }
    const block = BLOCK_TAGS.has(tag);
    if (block) output += "\n";
    const children = node.childNodes || [];
    for (let index = 0; index < children.length; index += 1) visit(children[index]);
    if (block) output += "\n";
  };

  visit(root);
  return normalizeExtractedText(output);
}

export function joinPdfTextItems(items) {
  const lines = [];
  let line = "";

  for (const item of Array.isArray(items) ? items : []) {
    const raw = typeof item?.str === "string" ? item.str : "";
    if (raw) {
      const normalized = raw.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ");
      const parts = normalized.split("\n");
      for (let index = 0; index < parts.length; index += 1) {
        const part = parts[index];
        if (part) {
          if (line && !/\s$/.test(line) && !/^[\s.,;:!?)]/.test(part)) line += " ";
          line += part;
        }
        if (index < parts.length - 1) {
          lines.push(line);
          line = "";
        }
      }
    }
    if (item?.hasEOL) {
      lines.push(line);
      line = "";
    }
  }
  if (line) lines.push(line);

  return normalizeExtractedText(lines.join("\n"));
}

export function isEpubRenderer(renderer) {
  if (!renderer) return false;
  if (renderer.type === "epub") return true;
  if (renderer.type === "pdf") return false;
  return typeof renderer.getView === "function";
}

export function getEpubSelectionText(renderer) {
  const view = renderer?.getView?.();
  const contents = view?.renderer?.getContents?.() || [];
  for (const content of contents) {
    const doc = content?.doc;
    const selection =
      doc?.getSelection?.() || doc?.defaultView?.getSelection?.() || doc?.getSelection?.();
    const text = selection?.toString?.() || "";
    if (!text.trim()) continue;
    const range = getSelectionRange(selection);
    if (range && !isSelectionVisibleForRenderer(renderer, range)) continue;
    return text;
  }
  return "";
}

export function getSelectionText(renderer, scope = globalThis) {
  if (isEpubRenderer(renderer)) {
    const epubSelection = getEpubSelectionText(renderer);
    if (epubSelection.trim()) return epubSelection;
  }
  try {
    const selection = scope?.getSelection?.();
    const text = selection?.toString?.() || "";
    if (!text.trim()) return "";
    const range = getSelectionRange(selection);
    if (
      range &&
      !isEpubRenderer(renderer) &&
      !isSelectionVisibleForRenderer(renderer, range, scope)
    ) {
      return "";
    }
    return text;
  } catch {
    return "";
  }
}

export async function extractPdfPageText(renderer, pageNumber = null) {
  const pdfDoc = renderer?.getPdfDoc?.();
  if (!pdfDoc || typeof pdfDoc.getPage !== "function") return "";
  const current = resolvePdfPage(renderer);
  const requested = Number(pageNumber || current);
  const total = Number(pdfDoc.numPages) || requested;
  const pageIndex = Math.min(Math.max(1, Math.floor(requested)), Math.max(1, total));
  const page = await pdfDoc.getPage(pageIndex);
  const content = await page.getTextContent();
  return joinPdfTextItems(content?.items || []);
}

function extractDocumentMapText(doc, visibleRange = null) {
  if (!doc) return "";
  if (!visibleRange) return extractHtmlText(doc.body || doc.documentElement || doc);
  const map = buildDomTextMap(doc.body || doc.documentElement || doc, { doc });
  const sliced = sliceTextMapByRange(map, visibleRange);
  return sliced?.text ? normalizeExtractedText(sliced.text) : "";
}

export async function extractEpubSectionText(renderer) {
  const visibleRange = getVisibleRangeForRenderer(renderer);
  const rangeDoc = visibleRange?.startContainer?.ownerDocument || null;
  const view = renderer?.getView?.();
  const contents = view?.renderer?.getContents?.() || [];
  const seen = new Set();
  const parts = [];
  for (const content of contents) {
    const doc = content?.doc;
    if (!doc || seen.has(doc)) continue;
    seen.add(doc);
    if (rangeDoc && doc !== rangeDoc) continue;
    const text = extractDocumentMapText(doc, visibleRange);
    if (text) parts.push(text);
  }

  if (parts.length === 0 && !visibleRange) {
    const sectionIndex =
      typeof renderer?.getCurrentSection === "function"
        ? Math.max(0, Number(renderer.getCurrentSection()) || 0)
        : Math.max(0, Number(renderer?.getCurrentPage?.() || 1) - 1);
    const section = renderer?.getBook?.()?.sections?.[sectionIndex];
    if (section?.createDocument) {
      const doc = await section.createDocument();
      if (typeof doc === "string") {
        const parser = new DOMParser();
        const parsed = parser.parseFromString(doc, "application/xhtml+xml");
        const text = extractHtmlText(parsed.body || parsed.documentElement);
        if (text) parts.push(text);
      } else {
        const text = extractHtmlText(doc?.body || doc?.documentElement || doc);
        if (text) parts.push(text);
      }
    }
  } else if (parts.length === 0 && visibleRange && rangeDoc) {
    const text = extractDocumentMapText(rangeDoc, visibleRange);
    if (text) parts.push(text);
  }

  return normalizeExtractedText(parts.join("\n\n"));
}

export function getEpubNarrationLabel(renderer) {
  if (typeof renderer?.getNarrationLabel === "function") {
    const label = renderer.getNarrationLabel();
    if (typeof label === "string" && label.trim()) return label;
  }
  const page = Number(renderer?.getCurrentPage?.() || 1);
  const total = Number(renderer?.totalPages) || 1;
  return total > 1 ? t("tts.sectionPage", { page, total }) : t("tts.sectionCurrent");
}

/**
 * Obtiene el texto que se leerá: la selección activa si existe o, en caso
 * contrario, la página actual del PDF o la sección visible del EPUB.
 */
export async function captureTtsSource(renderer, scope = globalThis) {
  if (!renderer || renderer.isLoaded?.() === false) {
    return { text: "", label: "", kind: "none" };
  }

  const selection = getSelectionText(renderer, scope);
  if (selection.trim()) {
    return {
      text: normalizeTtsText(selection),
      label: t("tts.selectedText"),
      kind: "selection",
    };
  }

  if (isEpubRenderer(renderer)) {
    const text = await extractEpubSectionText(renderer);
    return {
      text,
      label: getEpubNarrationLabel(renderer),
      kind: "document",
    };
  }

  const pdfDoc = renderer.getPdfDoc?.();
  if (!pdfDoc) return { text: "", label: "", kind: "none" };
  const page = resolvePdfPage(renderer, scope);
  const total = Math.max(1, Number(pdfDoc.numPages) || 1);
  const text = await extractPdfPageText(renderer, page);
  return {
    text,
    label: t("tts.pageOfTotal", { page, total }),
    kind: "document",
  };
}
