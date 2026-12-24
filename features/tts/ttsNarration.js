/**
 * Construcción de bloques de narración por página/sección.
 *
 * Cada bloque incluye el mapa de texto a Rangos DOM para resaltar el fragmento
 * actual y puede empezar en una selección concreta. La navegación entre
 * páginas/secciones se hace bajo demanda para no cargar libros enteros.
 */

import { getScrollMode, isScrollMode } from "../../shared/state/scrollModeState.js";
import { t } from "../../shared/i18n/index.js";
import { getPreviewText, normalizeTtsText } from "./ttsText.js";
import {
  buildDomTextMap,
  createPlainTextMap,
  findFragmentRange,
  findSelectionStartIndex,
  sliceTextMap,
  sliceTextMapByRange,
} from "./ttsTextMap.js";
import { getVisibleRangeForRenderer, resolvePdfPage } from "./ttsVisibility.js";
import {
  extractEpubSectionText,
  extractPdfPageText,
  getEpubNarrationLabel,
  isEpubRenderer,
} from "./ttsExtractor.js";

export function getNarrationTotalPages(renderer) {
  const direct = Number(renderer?.totalPages);
  if (Number.isFinite(direct) && direct > 0) return Math.round(direct);
  const pdfDoc = renderer?.getPdfDoc?.();
  const total = Number(pdfDoc?.numPages);
  if (Number.isFinite(total) && total > 0) return Math.round(total);
  return 1;
}

export function getNarrationPage(renderer) {
  if (renderer && !isEpubRenderer(renderer)) {
    const page = resolvePdfPage(renderer);
    return Number.isFinite(page) && page > 0 ? Math.round(page) : 1;
  }
  const page = Number(renderer?.getCurrentPage?.());
  return Number.isFinite(page) && page > 0 ? Math.round(page) : 1;
}

function buildLabel(renderer, page, total) {
  if (isEpubRenderer(renderer)) {
    return getEpubNarrationLabel(renderer);
  }
  return t("tts.pageOfTotal", { page, total });
}

function findPdfTextLayer(page, scope = globalThis) {
  const doc = scope?.document || (typeof document !== "undefined" ? document : null);
  if (!doc) return null;

  if (isScrollMode()) {
    const scrollLayer = doc.querySelector(`[data-page="${page}"] .textLayer`);
    if (scrollLayer) return scrollLayer;
  }

  const viewerLayer = doc.querySelector("#viewer .textLayer");
  if (viewerLayer) {
    const layerPage = Number(viewerLayer.dataset?.pageNumber);
    if (!Number.isFinite(layerPage) || layerPage === 0 || layerPage === Number(page)) {
      return viewerLayer;
    }
  }

  const anyLayer = doc.querySelector(`[data-page="${page}"] .textLayer`);
  return anyLayer || null;
}

function getEpubContentDocs(renderer) {
  const view = renderer?.getView?.();
  const contents = view?.renderer?.getContents?.() || renderer?.getContents?.() || [];
  const docs = [];
  const seen = new Set();
  for (const content of contents) {
    const doc = content?.doc;
    if (!doc || seen.has(doc)) continue;
    seen.add(doc);
    docs.push(doc);
  }
  return docs;
}

function buildEpubMap(renderer) {
  const docs = getEpubContentDocs(renderer);
  const roots = docs.map((doc) => doc.body || doc.documentElement || doc).filter(Boolean);
  if (roots.length === 0) return null;
  return buildDomTextMap(roots, { doc: docs[0] });
}

async function buildPdfMap(renderer, page, scope) {
  const layer = findPdfTextLayer(page, scope);
  if (layer) {
    const map = buildDomTextMap(layer, {
      doc: layer.ownerDocument,
    });
    if (map.text) return map;
  }
  return createPlainTextMap(await extractPdfPageText(renderer, page));
}

function sliceFromSelection(map, startRange, selectionText) {
  if (!map) return map;
  if (startRange && map.positions?.length > 0) {
    const startIndex = findSelectionStartIndex(map, startRange);
    if (startIndex < map.text.length) {
      const sliced = sliceTextMap(map, startIndex);
      if (sliced.text.trim()) return sliced;
    }
  }

  const selected = normalizeTtsText(selectionText || "");
  if (!selected) return map;
  if (map.positions?.length > 0) {
    const match = findFragmentRange(map, selected, 0);
    if (match) return sliceTextMap(map, match.start);
  }
  const index = map.text.indexOf(selected);
  if (index >= 0) return sliceTextMap(map, index);
  return { ...createPlainTextMap(selected, map.doc), doc: map.doc };
}

/**
 * Crea el bloque de narración de una página (PDF) o sección (EPUB).
 * @param {object} renderer
 * @param {{ page?: number, startRange?: Range|null, selectionText?: string, scope?: object }} options
 */
export async function createNarrationChunk(
  renderer,
  { page = null, startRange = null, selectionText = "", scope = globalThis } = {},
) {
  if (!renderer) {
    return {
      text: "",
      textMap: { text: "", positions: [], doc: null },
      page: 1,
      total: 1,
      kind: "none",
      label: "",
    };
  }

  const total = getNarrationTotalPages(renderer);
  const currentPage = Math.max(1, Math.min(getNarrationPage(renderer), total));
  const targetPage = page == null ? currentPage : Math.max(1, Math.min(Number(page) || 1, total));

  let map = null;
  if (isEpubRenderer(renderer)) {
    map = buildEpubMap(renderer);
    const visibleRange = getVisibleRangeForRenderer(renderer);
    if (visibleRange) {
      const visibleMap = map ? sliceTextMapByRange(map, visibleRange) : null;
      map = visibleMap || createPlainTextMap("", map?.doc || null);
    } else if (!map || !map.text) {
      const text = await extractEpubSectionText(renderer);
      map = createPlainTextMap(
        text,
        renderer?.getView?.()?.renderer?.getContents?.()?.[0]?.doc || null,
      );
    }
  } else {
    map = await buildPdfMap(renderer, targetPage, scope);
  }

  if (startRange || normalizeTtsText(selectionText || "")) {
    map = sliceFromSelection(map, startRange, selectionText);
  }
  if (!map) map = createPlainTextMap("");

  return {
    text: map.text || "",
    textMap: map,
    page: targetPage,
    total,
    kind: map.text ? "document" : "none",
    label: map.text ? buildLabel(renderer, targetPage, total) : "",
  };
}

/**
 * Lleva el renderer a la página o sección indicada y espera a que termine la
 * navegación para poder extraer su texto ya actualizado.
 */
export async function advanceRendererPage(renderer, page) {
  if (!renderer) return false;
  if (isEpubRenderer(renderer)) {
    if (typeof renderer.renderPage === "function") {
      await renderer.renderPage(page);
    } else if (typeof renderer.goTo === "function") {
      await renderer.goTo(page);
    }
    return true;
  }

  if (isScrollMode()) {
    getScrollMode()?.goToPage?.(page);
    if (typeof renderer.renderPage === "function") {
      await renderer.renderPage(page);
    }
    return true;
  }

  if (typeof renderer.renderPage === "function") {
    await renderer.renderPage(page);
    return true;
  }
  return false;
}

/** Texto corto para vistas previas (reexportado para evitar duplicar lógica). */
export function previewChunkText(chunk, maxLength = 360) {
  return getPreviewText(chunk?.text || "", maxLength);
}
